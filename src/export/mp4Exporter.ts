import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { computeCuePose, SETTLED_POSE } from "../domain/motion.ts";
import { buildStreamTimeline } from "../domain/streamTimeline.ts";
import { computeCueDurationMs } from "../domain/tokenizer.ts";
import {
  isContinuousStreamMotion,
  isCueInQuote,
  type CanvasSize,
  type RenderSettings,
  type TokenCue,
} from "../domain/types.ts";
import { renderCueFrame } from "../render/frameRenderer.ts";
import { prepareStreamLayout, renderPreparedStreamFrame } from "../render/streamRenderer.ts";
import { acquireContext2D, defaultDomCanvasFactory, type CanvasFactory } from "./canvasFactory.ts";

const MP4_STREAM_FPS = 30;
const MAX_ENCODER_QUEUE = 4;

const AVC_CODEC_CANDIDATES = [
  "avc1.420028",
  "avc1.42001f",
  "avc1.4d002a",
  "avc1.42E01E",
] as const;

export function isWebCodecsAvailable(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

async function selectSupportedCodec(
  width: number,
  height: number,
): Promise<VideoEncoderConfig | null> {
  if (!isWebCodecsAvailable()) {
    return null;
  }

  const bitrate = Math.max(500_000, Math.round(width * height * 2.5));
  for (const codec of AVC_CODEC_CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: MP4_STREAM_FPS,
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) {
        return support.config ?? config;
      }
    } catch {
      // Try next profile candidate.
    }
  }

  return null;
}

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

function waitForEncoderSlot(
  encoder: VideoEncoder,
  getError: () => Error | null,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  const err = getError();
  if (err) {
    return Promise.reject(err);
  }
  if (encoder.encodeQueueSize < MAX_ENCODER_QUEUE || encoder.state === "closed") {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      encoder.removeEventListener("dequeue", check);
      signal?.removeEventListener("abort", onAbort);
      clearInterval(watchdog);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };

    const check = () => {
      const currentErr = getError();
      if (currentErr) {
        finish(currentErr);
        return;
      }
      if (encoder.encodeQueueSize < MAX_ENCODER_QUEUE || encoder.state === "closed") {
        finish();
      }
    };

    const onAbort = () => {
      finish(new DOMException("Export cancelled.", "AbortError"));
    };

    const watchdog = setInterval(check, 40);
    encoder.addEventListener("dequeue", check);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function flushEncoderSafely(
  encoder: VideoEncoder,
  getError: () => Error | null,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  const err = getError();
  if (err) {
    throw err;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      clearInterval(errorCheck);
      clearTimeout(timeout);
      if (error !== undefined) {
        reject(error instanceof Error ? error : new Error(String(error)));
      } else {
        resolve();
      }
    };

    const onAbort = () => finish(new DOMException("Export cancelled.", "AbortError"));
    const errorCheck = setInterval(() => {
      const currentErr = getError();
      if (currentErr) {
        finish(currentErr);
      }
    }, 50);
    const timeout = setTimeout(() => {
      finish(new Error("VideoEncoder timed out while finalizing MP4."));
    }, 20_000);

    signal?.addEventListener("abort", onAbort, { once: true });
    encoder.flush().then(
      () => {
        const currentErr = getError();
        if (currentErr) {
          finish(currentErr);
        } else {
          finish();
        }
      },
      (flushErr) => finish(flushErr),
    );
  });
}

export async function exportMp4Blob(
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedCues: number) => void,
  createCanvas: CanvasFactory = defaultDomCanvasFactory,
  signal?: AbortSignal,
): Promise<Blob> {
  throwIfAborted(signal);

  const evenWidth = size.width % 2 === 0 ? size.width : size.width - 1;
  const evenHeight = size.height % 2 === 0 ? size.height : size.height - 1;
  const config = await selectSupportedCodec(evenWidth, evenHeight);

  if (!config) {
    throw new Error(
      "MP4 export requires WebCodecs H.264 support (Chrome, Edge, or Safari 16.4+). Use GIF export in this browser.",
    );
  }

  const canvas = createCanvas(evenWidth, evenHeight);
  const ctx = acquireContext2D(canvas, false);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width: evenWidth,
      height: evenHeight,
      frameRate: MP4_STREAM_FPS,
    },
    fastStart: "in-memory",
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure(config);

  const frameDurationUs = Math.round(1_000_000 / MP4_STREAM_FPS);
  const renderSize = { width: evenWidth, height: evenHeight };

  try {
    if (isContinuousStreamMotion(settings.motionMode)) {
      const timeline = buildStreamTimeline(cues, settings.wpm);
      const layout = prepareStreamLayout(ctx, timeline, renderSize, settings);
      const totalFrames = Math.max(1, Math.round((timeline.totalDurationMs / 1000) * MP4_STREAM_FPS));
      const frameStepMs = 1000 / MP4_STREAM_FPS;

      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        await waitForEncoderSlot(encoder, () => encoderError, signal);
        if (encoder.state !== "configured") {
          throw encoderError ?? new Error("VideoEncoder closed unexpectedly.");
        }

        const globalTimeMs = (frameIdx + 0.5) * frameStepMs;
        renderPreparedStreamFrame(ctx, layout, globalTimeMs, renderSize, settings);

        const timestampUs = frameIdx * frameDurationUs;
        const frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        try {
          encoder.encode(frame, { keyFrame: frameIdx % (MP4_STREAM_FPS * 2) === 0 });
        } finally {
          frame.close();
        }

        if (frameIdx % 12 === 0 || frameIdx === totalFrames - 1) {
          const mappedCues = Math.min(
            cues.length,
            Math.max(1, Math.round(((frameIdx + 1) / totalFrames) * cues.length)),
          );
          onProgress(mappedCues);
          await yieldTurn();
        }
      }
    } else {
      const isAnimated = settings.motionMode !== "instant";
      let frameIndex = 0;
      let prevInQuote = false;

      for (let i = 0; i < cues.length; i++) {
        throwIfAborted(signal);
        if (encoderError) {
          throw encoderError;
        }

        const cue = cues[i]!;
        const durationMs = computeCueDurationMs(cue, settings.wpm);
        const repeatFrames = Math.max(1, Math.round((durationMs / 1000) * MP4_STREAM_FPS));

        if (!isAnimated) {
          const progressRatio = cues.length > 0 ? (i + 1) / cues.length : 1;
          renderCueFrame(ctx, cue, renderSize, settings, progressRatio, SETTLED_POSE);
        }

        for (let repeat = 0; repeat < repeatFrames; repeat++) {
          await waitForEncoderSlot(encoder, () => encoderError, signal);
          if (encoder.state !== "configured") {
            throw encoderError ?? new Error("VideoEncoder closed unexpectedly.");
          }

          if (isAnimated) {
            const cueProgress = (repeat + 0.5) / repeatFrames;
            const progressRatio = cues.length > 0 ? (i + cueProgress) / cues.length : 1;
            const pose = computeCuePose(
              cue,
              cueProgress,
              durationMs,
              settings.motionMode,
              prevInQuote,
            );
            renderCueFrame(ctx, cue, renderSize, settings, progressRatio, pose);
          }

          const timestampUs = frameIndex * frameDurationUs;
          const frame = new VideoFrame(canvas, {
            timestamp: timestampUs,
            duration: frameDurationUs,
          });
          try {
            encoder.encode(frame, { keyFrame: frameIndex % (MP4_STREAM_FPS * 2) === 0 });
          } finally {
            frame.close();
          }
          frameIndex += 1;

          if (repeat > 0 && repeat % 12 === 0) {
            await yieldTurn();
          }
        }

        prevInQuote = isCueInQuote(cue);
        onProgress(i + 1);
        if (i % 4 === 0 || i === cues.length - 1) {
          await yieldTurn();
        }
      }
    }

    await flushEncoderSafely(encoder, () => encoderError, signal);
    muxer.finalize();
  } finally {
    if (encoder.state !== "closed") {
      encoder.close();
    }
  }

  return new Blob([target.buffer], { type: "video/mp4" });
}
