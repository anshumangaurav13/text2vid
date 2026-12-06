import type {
  CanvasSize,
  ExportFormat,
  RenderSettings,
  TokenCue,
} from "../domain/types.ts";
import { exportGifBlob } from "./gifExporter.ts";
import { exportMp4Blob, isWebCodecsAvailable } from "./mp4Exporter.ts";

export { isWebCodecsAvailable };

export interface ExportResult {
  readonly blobUrl: string;
  readonly filename: string;
  readonly bytes: number;
}

export async function runExport(
  format: ExportFormat,
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedFrames: number) => void,
): Promise<ExportResult> {
  if (cues.length === 0) {
    throw new Error("Add some text before exporting.");
  }

  await document.fonts.ready;

  const blob =
    format === "gif"
      ? await exportGifBlob(cues, size, settings, onProgress)
      : await exportMp4Blob(cues, size, settings, onProgress);

  const blobUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const filename = `text2vid-${stamp}.${format}`;

  return {
    blobUrl,
    filename,
    bytes: blob.size,
  };
}
