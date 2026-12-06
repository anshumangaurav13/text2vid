import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { computeCuePose, SETTLED_POSE } from "../domain/motion.ts";
import { computeCueDurationMs } from "../domain/tokenizer.ts";
import type { CanvasSize, RenderSettings, TokenCue } from "../domain/types.ts";
import { renderCueFrame } from "../render/frameRenderer.ts";

function nextAnimationTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function buildGifSlices(
  cue: TokenCue,
  durationMs: number,
  kineticEnabled: boolean,
): readonly { progress: number; delayMs: number }[] {
  // Keep GIF timing >= 20ms per slice so browsers respect frame delays without inflating file size.
  if (!kineticEnabled || cue.kind === "pause" || durationMs < 150) {
    return [{ progress: 0.5, delayMs: Math.max(20, durationMs) }];
  }

  const slices = [
    { progress: 0.08, delayMs: 30 },
    { progress: 0.2, delayMs: 30 },
    { progress: 0.34, delayMs: 30 },
    { progress: 0.65, delayMs: Math.max(40, durationMs - 90) },
  ];
  return slices;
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
  const kineticEnabled = settings.motionMode === "kinetic";
  let prevInQuote = false;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const durationMs = computeCueDurationMs(cue, settings.wpm);
    const slices = buildGifSlices(cue, durationMs, kineticEnabled);

    for (const slice of slices) {
      const progressRatio = cues.length > 0 ? (i + slice.progress) / cues.length : 1;
      const pose = kineticEnabled
        ? computeCuePose(cue, slice.progress, durationMs, true, prevInQuote)
        : SETTLED_POSE;

      renderCueFrame(ctx, cue, size, settings, progressRatio, pose);

      const { data } = ctx.getImageData(0, 0, size.width, size.height);
      const palette = quantize(data, 64);
      const indexed = applyPalette(data, palette);

      encoder.writeFrame(indexed, size.width, size.height, {
        palette,
        delay: slice.delayMs,
        repeat: 0,
      });
    }

    prevInQuote = cue.kind === "word" ? cue.word.inQuote : cue.inQuote;
    onProgress(i + 1);
    await nextAnimationTick();
  }

  encoder.finish();
  return new Blob([encoder.bytesView()], { type: "image/gif" });
}
