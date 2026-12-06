import { easeOutCubic } from "./motion.ts";
import { computeCueDurationMs } from "./tokenizer.ts";
import type { TokenCue } from "./types.ts";

export interface StreamTokenTiming {
  readonly cueIndex: number;
  readonly cue: Extract<TokenCue, { kind: "word" | "heading" }>;
  readonly startMs: number;
  readonly endMs: number;
  readonly midMs: number;
}

export interface StreamParagraph {
  readonly index: number;
  readonly tokens: readonly StreamTokenTiming[];
  readonly startMs: number;
  readonly endMs: number;
  readonly inQuote: boolean;
}

export interface StreamTransition {
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly startMs: number;
  readonly endMs: number;
}

export interface StreamTimeline {
  readonly paragraphs: readonly StreamParagraph[];
  readonly transitions: readonly StreamTransition[];
  readonly totalDurationMs: number;
  readonly cueStartTimesMs: readonly number[];
}

export interface AnchorPoint {
  readonly timeMs: number;
  readonly value: number;
}

/**
 * Splits a cue stream into timed paragraph segments and explicit paragraph-shift transitions.
 */
export function buildStreamTimeline(
  cues: readonly TokenCue[],
  wpm: number,
): StreamTimeline {
  const paragraphs: StreamParagraph[] = [];
  const transitions: StreamTransition[] = [];
  const cueStartTimesMs: number[] = [];

  let cursorMs = 0;
  let currentTokens: StreamTokenTiming[] = [];
  let paraStartMs = 0;
  let paraEndMs = 0;
  let paraHasQuote = false;

  const flushParagraph = (endMs: number) => {
    if (currentTokens.length === 0) {
      return;
    }
    paragraphs.push({
      index: paragraphs.length,
      tokens: currentTokens,
      startMs: paraStartMs,
      endMs: Math.max(paraStartMs, endMs),
      inQuote: paraHasQuote,
    });
    currentTokens = [];
    paraHasQuote = false;
  };

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const durationMs = computeCueDurationMs(cue, wpm);
    cueStartTimesMs.push(cursorMs);

    if (cue.kind === "word" || cue.kind === "heading") {
      if (currentTokens.length === 0) {
        paraStartMs = cursorMs;
      }
      const startMs = cursorMs;
      const endMs = cursorMs + durationMs;
      currentTokens.push({
        cueIndex: i,
        cue,
        startMs,
        endMs,
        midMs: (startMs + endMs) / 2,
      });
      if (cue.kind === "word" && cue.word.inQuote) {
        paraHasQuote = true;
      }
      paraEndMs = endMs;
    } else if (cue.reason === "paragraph" && currentTokens.length > 0) {
      const transStart = paraEndMs;
      const transEnd = cursorMs + durationMs;
      flushParagraph(transStart);
      transitions.push({
        fromIndex: paragraphs.length - 1,
        toIndex: paragraphs.length,
        startMs: transStart,
        endMs: Math.max(transStart + 180, transEnd),
      });
    }

    cursorMs += durationMs;
  }

  flushParagraph(cursorMs);

  return {
    paragraphs,
    transitions,
    totalDurationMs: cursorMs,
    cueStartTimesMs,
  };
}

/**
 * Computes continuous floating paragraph index (`0 .. paragraphs.length - 1`) with easeOutCubic
 * shifts during paragraph transitions.
 */
export function resolveActiveLanePosition(
  timeline: StreamTimeline,
  globalTimeMs: number,
): number {
  const { paragraphs, transitions } = timeline;
  if (paragraphs.length <= 1) {
    return 0;
  }

  for (const tr of transitions) {
    if (globalTimeMs < tr.startMs) {
      return tr.fromIndex;
    }
    if (globalTimeMs <= tr.endMs) {
      const span = Math.max(1, tr.endMs - tr.startMs);
      const t = (globalTimeMs - tr.startMs) / span;
      return tr.fromIndex + easeOutCubic(t);
    }
  }

  return paragraphs.length - 1;
}

/**
 * Piecewise linear interpolation across monotonic time anchors.
 */
export function interpolateAnchors(
  anchors: readonly AnchorPoint[],
  timeMs: number,
): number {
  if (anchors.length === 0) {
    return 0;
  }
  if (timeMs <= anchors[0]!.timeMs) {
    return anchors[0]!.value;
  }
  const last = anchors[anchors.length - 1]!;
  if (timeMs >= last.timeMs) {
    return last.value;
  }

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i]!;
    const b = anchors[i + 1]!;
    if (timeMs <= b.timeMs) {
      const span = Math.max(1, b.timeMs - a.timeMs);
      const t = (timeMs - a.timeMs) / span;
      return a.value + (b.value - a.value) * t;
    }
  }

  return last.value;
}
