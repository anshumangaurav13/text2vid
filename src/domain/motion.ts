import { isCueInQuote, type TokenCue } from "./types.ts";

export interface CuePose {
  readonly opacity: number;
  readonly scale: number;
  readonly translateYRatio: number; // fraction of fontSize
  readonly punctOffsetRatio: number; // fraction of fontSize for secondary-action punctuation settle
  readonly punctOpacityFactor: number;
  readonly quoteBarScaleY: number;
}

export const SETTLED_POSE: CuePose = {
  opacity: 1,
  scale: 1,
  translateYRatio: 0,
  punctOffsetRatio: 0,
  punctOpacityFactor: 1,
  quoteBarScaleY: 1,
};

export function clamp01(t: number): number {
  if (!Number.isFinite(t)) {
    return 0;
  }
  return Math.min(1, Math.max(0, t));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutBack(t: number, overshoot = 1.4): number {
  const x = clamp01(t);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + overshoot * Math.pow(x - 1, 2);
}

export function easeInQuad(t: number): number {
  const x = clamp01(t);
  return x * x;
}

const EMPHASIS_RE = /(?:!|^[A-Z0-9]{2,}[.,!?;:]*$)/;

/**
 * Computes the deterministic visual pose for a cue at normalized progress `t ∈ [0, 1]`.
 * Keeps entrance crisp (first ~90ms) so fast reading remains sharp while adding Slow In/Out,
 * subtle Squash/Overshoot on emphasis, Secondary Action on punctuation, and Anticipation on exit.
 */
export function computeCuePose(
  cue: TokenCue | null,
  cueProgress: number,
  cueDurationMs: number,
  kineticEnabled: boolean,
  prevInQuote = false,
): CuePose {
  if (!kineticEnabled || !cue) {
    return SETTLED_POSE;
  }

  const t = clamp01(cueProgress);
  const safeDuration = Math.max(40, cueDurationMs);

  // Quote bar enters smoothly if transitioning into a quote; stays steady inside multi-word quotes.
  const inQuote = isCueInQuote(cue);
  const quoteEnterWindow = Math.min(0.45, 110 / safeDuration);
  const quoteBarScaleY =
    inQuote && !prevInQuote ? easeOutCubic(t / quoteEnterWindow) : 1;

  if (cue.kind === "pause") {
    return {
      ...SETTLED_POSE,
      quoteBarScaleY,
    };
  }

  if (cue.kind === "heading") {
    const enterFraction = Math.min(0.35, Math.max(0.12, 130 / safeDuration));
    const easedEnter = easeOutCubic(clamp01(t / enterFraction));
    return {
      opacity: 0.2 + 0.8 * easedEnter,
      scale: 0.96 + 0.04 * easedEnter,
      translateYRatio: (1 - easedEnter) * 0.18,
      punctOffsetRatio: 0,
      punctOpacityFactor: 1,
      quoteBarScaleY: 1,
    };
  }

  // Cap entrance duration in real milliseconds (~95ms) so high WPM never feels sluggish.
  const enterFraction = Math.min(0.42, Math.max(0.14, 95 / safeDuration));
  const exitStart = Math.max(enterFraction + 0.1, 1 - Math.min(0.18, 55 / safeDuration));

  const enterT = clamp01(t / enterFraction);
  const isEmphatic = EMPHASIS_RE.test(cue.word.text);

  // Primary entrance: Slow Out settle upward + slight scale convergence.
  const easedEnter = easeOutCubic(enterT);
  const scaleEase = isEmphatic ? easeOutBack(enterT, 1.55) : easedEnter;

  const startScale = isEmphatic ? 0.88 : 0.94;
  let scale = startScale + (1 - startScale) * scaleEase;
  let translateYRatio = (1 - easedEnter) * 0.16;
  let opacity = 0.25 + 0.75 * easedEnter;

  // Secondary Action (Overlapping): outer punctuation lags slightly behind the word core.
  const punctT = clamp01((t - enterFraction * 0.18) / enterFraction);
  const easedPunct = easeOutCubic(punctT);
  const punctOffsetRatio = (1 - easedPunct) * 0.08;
  const punctOpacityFactor = 0.35 + 0.65 * easedPunct;

  // Gentle exit anticipation at the very tail of longer cues (only when followed by a pause or slow pace).
  if (t > exitStart && safeDuration >= 220) {
    const exitT = clamp01((t - exitStart) / (1 - exitStart));
    const exitEase = easeInQuad(exitT);
    opacity *= 1 - 0.18 * exitEase;
    scale *= 1 - 0.015 * exitEase;
    translateYRatio -= 0.04 * exitEase;
  }

  return {
    opacity,
    scale,
    translateYRatio,
    punctOffsetRatio,
    punctOpacityFactor,
    quoteBarScaleY,
  };
}
