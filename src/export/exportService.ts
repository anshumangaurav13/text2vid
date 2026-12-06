import type {
  CanvasSize,
  ExportFormat,
  RenderSettings,
  TokenCue,
} from "../domain/types.ts";
import { exportGifBlob } from "./gifExporter.ts";
import { exportMp4Blob, isWebCodecsAvailable } from "./mp4Exporter.ts";
import type { WorkerExportRequest, WorkerExportResponse } from "./exportWorker.ts";

export { isWebCodecsAvailable };

export interface ExportResult {
  readonly blobUrl: string;
  readonly filename: string;
  readonly bytes: number;
}

export interface FontPayload {
  readonly family: string;
  readonly buffer: ArrayBuffer;
}

function canUseWorkerExport(): boolean {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
}

function runWorkerExport(
  format: ExportFormat,
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  fontBytes: FontPayload | null,
  onProgress: (completedCues: number) => void,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./exportWorker.ts", import.meta.url), {
      type: "module",
    });

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<WorkerExportResponse>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        onProgress(msg.completedCues);
      } else if (msg.type === "done") {
        cleanup();
        resolve(new Blob([msg.buffer], { type: msg.mimeType }));
      } else {
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "Export worker error."));
    };

    const clonedBuffer = fontBytes ? fontBytes.buffer.slice(0) : null;
    const payload: WorkerExportRequest = {
      format,
      cues,
      size,
      settings,
      fontBytes: clonedBuffer && fontBytes ? { family: fontBytes.family, buffer: clonedBuffer } : null,
    };

    if (clonedBuffer) {
      worker.postMessage(payload, [clonedBuffer]);
    } else {
      worker.postMessage(payload);
    }
  });
}

export async function runExport(
  format: ExportFormat,
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedCues: number) => void,
  fontBytes: FontPayload | null = null,
): Promise<ExportResult> {
  if (cues.length === 0) {
    throw new Error("Add some text before exporting.");
  }

  await document.fonts.ready;

  let blob: Blob;
  if (canUseWorkerExport()) {
    try {
      blob = await runWorkerExport(format, cues, size, settings, fontBytes, onProgress);
    } catch {
      blob =
        format === "gif"
          ? await exportGifBlob(cues, size, settings, onProgress)
          : await exportMp4Blob(cues, size, settings, onProgress);
    }
  } else {
    blob =
      format === "gif"
        ? await exportGifBlob(cues, size, settings, onProgress)
        : await exportMp4Blob(cues, size, settings, onProgress);
  }

  const blobUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const filename = `text2vid-${stamp}.${format}`;

  return {
    blobUrl,
    filename,
    bytes: blob.size,
  };
}
