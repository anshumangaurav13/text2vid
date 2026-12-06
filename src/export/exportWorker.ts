import type { CanvasSize, ExportFormat, RenderSettings, TokenCue } from "../domain/types.ts";
import { offscreenCanvasFactory } from "./canvasFactory.ts";
import { exportGifBlob } from "./gifExporter.ts";
import { exportMp4Blob } from "./mp4Exporter.ts";

export interface WorkerExportRequest {
  readonly format: ExportFormat;
  readonly cues: readonly TokenCue[];
  readonly size: CanvasSize;
  readonly settings: RenderSettings;
  readonly fontBytes?: { readonly family: string; readonly buffer: ArrayBuffer } | null;
}

export type WorkerExportResponse =
  | { readonly type: "progress"; readonly completedCues: number }
  | { readonly type: "done"; readonly buffer: ArrayBuffer; readonly mimeType: string }
  | { readonly type: "error"; readonly message: string };

async function ensureWorkerFont(
  fontBytes: WorkerExportRequest["fontBytes"],
): Promise<void> {
  if (!fontBytes || typeof FontFace === "undefined") {
    return;
  }
  const workerSelf = self as unknown as { fonts?: FontFaceSet };
  if (!workerSelf.fonts) {
    return;
  }
  const cleanFamily = fontBytes.family.replace(/^["']|["'].*$/g, "");
  if (!cleanFamily) {
    return;
  }
  const face = new FontFace(cleanFamily, fontBytes.buffer);
  await face.load();
  workerSelf.fonts.add(face);
}

self.onmessage = async (event: MessageEvent<WorkerExportRequest>) => {
  const { format, cues, size, settings, fontBytes } = event.data;

  try {
    await ensureWorkerFont(fontBytes);

    const onProgress = (completedCues: number) => {
      const msg: WorkerExportResponse = { type: "progress", completedCues };
      self.postMessage(msg);
    };

    const blob =
      format === "gif"
        ? await exportGifBlob(cues, size, settings, onProgress, offscreenCanvasFactory)
        : await exportMp4Blob(cues, size, settings, onProgress, offscreenCanvasFactory);

    const buffer = await blob.arrayBuffer();
    const msg: WorkerExportResponse = {
      type: "done",
      buffer,
      mimeType: blob.type,
    };
    const workerScope = self as unknown as {
      postMessage(message: WorkerExportResponse, transfer: Transferable[]): void;
    };
    workerScope.postMessage(msg, [buffer]);
  } catch (err) {
    const msg: WorkerExportResponse = {
      type: "error",
      message: err instanceof Error ? err.message : "Worker export failed.",
    };
    self.postMessage(msg);
  }
};
