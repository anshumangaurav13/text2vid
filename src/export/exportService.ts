import type {
  CanvasSize,
  ExportFormat,
  RenderSettings,
  TokenCue,
} from "../domain/types.ts";
import { exportGifBlob } from "./gifExporter.ts";
import { exportMp4Blob, isWebCodecsAvailable } from "./mp4Exporter.ts";
import type { WorkerExportResponse, WorkerIncomingMessage } from "./exportWorker.ts";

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

class WorkerStartupError extends Error {}

function runWorkerExport(
  format: ExportFormat,
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  fontBytes: FontPayload | null,
  onProgress: (completedCues: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Export cancelled.", "AbortError"));
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL("./exportWorker.ts", import.meta.url), {
        type: "module",
      });
    } catch (err) {
      reject(new WorkerStartupError(err instanceof Error ? err.message : "Worker init failed."));
      return;
    }

    let receivedProgressOrDone = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      try {
        const cancelMsg: WorkerIncomingMessage = { type: "cancel" };
        worker.postMessage(cancelMsg);
      } finally {
        cleanup();
        reject(new DOMException("Export cancelled.", "AbortError"));
      }
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    worker.onmessage = (event: MessageEvent<WorkerExportResponse>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        receivedProgressOrDone = true;
        onProgress(msg.completedCues);
      } else if (msg.type === "done") {
        receivedProgressOrDone = true;
        cleanup();
        resolve(new Blob([msg.buffer], { type: msg.mimeType }));
      } else {
        cleanup();
        if (msg.cancelled) {
          reject(new DOMException("Export cancelled.", "AbortError"));
        } else {
          reject(new Error(msg.message));
        }
      }
    };

    worker.onerror = (event) => {
      cleanup();
      const errMsg = event.message || "Export worker error.";
      if (!receivedProgressOrDone) {
        reject(new WorkerStartupError(errMsg));
      } else {
        reject(new Error(errMsg));
      }
    };

    const clonedBuffer = fontBytes ? fontBytes.buffer.slice(0) : null;
    const payload: WorkerIncomingMessage = {
      type: "start",
      format,
      cues,
      size,
      settings,
      fontBytes:
        clonedBuffer && fontBytes ? { family: fontBytes.family, buffer: clonedBuffer } : null,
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
  signal?: AbortSignal,
): Promise<ExportResult> {
  if (cues.length === 0) {
    throw new Error("Add some text before exporting.");
  }

  await document.fonts.ready;

  let blob: Blob;
  if (canUseWorkerExport()) {
    try {
      blob = await runWorkerExport(
        format,
        cues,
        size,
        settings,
        fontBytes,
        onProgress,
        signal,
      );
    } catch (err) {
      // Only fall back to main thread if worker startup itself failed; never re-run encoding/abort errors.
      if (!(err instanceof WorkerStartupError)) {
        throw err;
      }
      blob =
        format === "gif"
          ? await exportGifBlob(cues, size, settings, onProgress, undefined, signal)
          : await exportMp4Blob(cues, size, settings, onProgress, undefined, signal);
    }
  } else {
    blob =
      format === "gif"
        ? await exportGifBlob(cues, size, settings, onProgress, undefined, signal)
        : await exportMp4Blob(cues, size, settings, onProgress, undefined, signal);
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
