import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { computeCuePose, hasExitSwoop, SETTLED_POSE } from "../domain/motion.ts";
import { buildStreamTimeline } from "../domain/streamTimeline.ts";
import { computeCueDurationMs } from "../domain/tokenizer.ts";
import {
  isContinuousStreamMotion,
  isCueInQuote,
  type CanvasSize,
  type MotionMode,
  type RenderSettings,
  type TokenCue,
} from "../domain/types.ts";
import { renderCueFrame } from "../render/frameRenderer.ts";
import { prepareStreamLayout, renderPreparedStreamFrame } from "../render/streamRenderer.ts";
import { acquireContext2D, defaultDomCanvasFactory, type CanvasFactory } from "./canvasFactory.ts";

const STREAM_GIF_FPS = 20;

function yieldTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Export cancelled.", "AbortError");
  }
}

function buildGifSlices(
  cue: TokenCue,
  durationMs: number,
  motionMode: MotionMode,
): readonly { progress: number; delayMs: number }[] {
  if (motionMode === "instant" || cue.kind === "pause" || durationMs < 150) {
    return [{ progress: 0.5, delayMs: Math.max(20, durationMs) }];
  }

  if (durationMs >= 210 && hasExitSwoop(motionMode)) {
    return [
      { progress: 0.08, delayMs: 30 },
      { progress: 0.2, delayMs: 30 },
      { progress: 0.34, delayMs: 30 },
      { progress: 0.55, delayMs: Math.max(30, durationMs - 150) },
      { progress: 0.85, delayMs: 30 },
      { progress: 0.95, delayMs: 30 },
    ];
  }

  return [
    { progress: 0.08, delayMs: 30 },
    { progress: 0.2, delayMs: 30 },
    { progress: 0.34, delayMs: 30 },
    { progress: 0.65, delayMs: Math.max(40, durationMs - 90) },
  ];
}

export async function exportGifBlob(
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedCues: number) => void,
  createCanvas: CanvasFactory = defaultDomCanvasFactory,
  signal?: AbortSignal,
): Promise<Blob> {
  throwIfAborted(signal);

  const canvas = createCanvas(size.width, size.height);
  const ctx = acquireContext2D(canvas, true);

  const encoder = GIFEncoder();

  if (isContinuousStreamMotion(settings.motionMode)) {
    const timeline = buildStreamTimeline(cues, settings.wpm);
    const layout = prepareStreamLayout(ctx, timeline, size, settings);
    const delayMs = Math.round(1000 / STREAM_GIF_FPS);
    const totalFrames = Math.max(1, Math.round((timeline.totalDurationMs / 1000) * STREAM_GIF_FPS));

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(signal);
      const globalTimeMs = (frameIdx + 0.5) * delayMs;
      renderPreparedStreamFrame(ctx, layout, globalTimeMs, size, settings);

      const { data } = ctx.getImageData(0, 0, size.width, size.height);
      const palette = quantize(data, 64);
      const indexed = applyPalette(data, palette);
      encoder.writeFrame(indexed, size.width, size.height, {
        palette,
        delay: delayMs,
        repeat: 0,
      });

      if (frameIdx % 4 === 0 || frameIdx === totalFrames - 1) {
        const mappedCues = Math.min(
          cues.length,
          Math.max(1, Math.round(((frameIdx + 1) / totalFrames) * cues.length)),
        );
        onProgress(mappedCues);
        await yieldTurn();
      }
    }

    encoder.finish();
    return new Blob([encoder.bytesView()], { type: "image/gif" });
  }

  const isAnimated = settings.motionMode !== "instant";
  let prevInQuote = false;

  for (let i = 0; i < cues.length; i++) {
    throwIfAborted(signal);
    const cue = cues[i]!;
    const durationMs = computeCueDurationMs(cue, settings.wpm);
    const slices = buildGifSlices(cue, durationMs, settings.motionMode);

    for (const slice of slices) {
      const progressRatio = cues.length > 0 ? (i + slice.progress) / cues.length : 1;
      const pose = isAnimated
        ? computeCuePose(cue, slice.progress, durationMs, settings.motionMode, prevInQuote)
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

    prevInQuote = isCueInQuote(cue);
    onProgress(i + 1);
    await yieldTurn();
  }

  encoder.finish();
  return new Blob([encoder.bytesView()], { type: "image/gif" });
}
