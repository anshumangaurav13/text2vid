import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { computeCueDurationMs } from "../domain/tokenizer.ts";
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
  onProgress: (completedCues: number) => void,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for GIF export.");
  }

  const encoder = GIFEncoder();

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const progressRatio = cues.length > 1 ? (i + 1) / cues.length : 1;
    renderCueFrame(ctx, cue, size, settings, progressRatio);

    const { data } = ctx.getImageData(0, 0, size.width, size.height);
    const palette = quantize(data, 64);
    const indexed = applyPalette(data, palette);
    const delayMs = computeCueDurationMs(cue, settings.wpm);

    encoder.writeFrame(indexed, size.width, size.height, {
      palette,
      delay: delayMs,
      repeat: 0,
    });

    onProgress(i + 1);
    await nextAnimationTick();
  }

  encoder.finish();
  return new Blob([encoder.bytesView()], { type: "image/gif" });
}
