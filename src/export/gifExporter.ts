import { applyPalette, GIFEncoder, quantize } from "gifenc";
import type { CanvasSize, RenderSettings, TokenCue } from "../domain/types.ts";
import { renderCueFrame } from "../render/frameRenderer.ts";

function nextAnimationTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function exportGifBlob(
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedFrames: number) => void,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for GIF export.");
  }

  const encoder = GIFEncoder();
  let completedFrames = 0;

  for (const cue of cues) {
    renderCueFrame(ctx, cue, size, settings);
    const { data } = ctx.getImageData(0, 0, size.width, size.height);
    const palette = quantize(data, 64);
    const indexed = applyPalette(data, palette);
    const delayMs = Math.max(20, Math.round((cue.frames * 1000) / settings.fps));

    encoder.writeFrame(indexed, size.width, size.height, {
      palette,
      delay: delayMs,
      repeat: 0,
    });

    completedFrames += cue.frames;
    onProgress(completedFrames);
    await nextAnimationTick();
  }

  encoder.finish();
  return new Blob([encoder.bytesView()], { type: "image/gif" });
}
