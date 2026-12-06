import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type { CanvasSize, RenderSettings, TokenCue } from "../domain/types.ts";
import { renderCueFrame } from "../render/frameRenderer.ts";

const AVC_CODEC_CANDIDATES = [
  "avc1.4d002a",
  "avc1.420028",
  "avc1.42001f",
  "avc1.42E01E",
] as const;

export function isWebCodecsAvailable(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

async function selectSupportedCodec(
  width: number,
  height: number,
  fps: number,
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
      framerate: fps,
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

function nextAnimationTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function exportMp4Blob(
  cues: readonly TokenCue[],
  size: CanvasSize,
  settings: RenderSettings,
  onProgress: (completedFrames: number) => void,
): Promise<Blob> {
  const evenWidth = size.width % 2 === 0 ? size.width : size.width - 1;
  const evenHeight = size.height % 2 === 0 ? size.height : size.height - 1;
  const config = await selectSupportedCodec(evenWidth, evenHeight, settings.fps);

  if (!config) {
    throw new Error(
      "MP4 export requires WebCodecs H.264 support (Chrome, Edge, or Safari 16.4+). Use GIF export in this browser.",
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = evenWidth;
  canvas.height = evenHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for MP4 export.");
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: "avc",
      width: evenWidth,
      height: evenHeight,
      frameRate: settings.fps,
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

  const frameDurationUs = Math.round(1_000_000 / settings.fps);
  let frameIndex = 0;

  try {
    for (const cue of cues) {
      if (encoderError) {
        throw encoderError;
      }

      renderCueFrame(ctx, cue, { width: evenWidth, height: evenHeight }, settings);

      for (let repeat = 0; repeat < cue.frames; repeat++) {
        const timestampUs = frameIndex * frameDurationUs;
        const frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        try {
          encoder.encode(frame, { keyFrame: frameIndex % Math.max(1, settings.fps * 2) === 0 });
        } finally {
          frame.close();
        }
        frameIndex += 1;
        onProgress(frameIndex);
      }

      await nextAnimationTick();
    }

    await encoder.flush();
    if (encoderError) {
      throw encoderError;
    }
    muxer.finalize();
  } finally {
    if (encoder.state !== "closed") {
      encoder.close();
    }
  }

  return new Blob([target.buffer], { type: "video/mp4" });
}
