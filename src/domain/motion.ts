import { isCueInQuote, type MotionMode, type TokenCue } from "./types.ts";

export interface CuePose {
  readonly opacity: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetXRatio: number; // fraction of canvas width
  readonly offsetYRatio: number; // fraction of canvas height
  readonly punctOffsetRatio: number; // fraction of fontSize for secondary-action punctuation settle
  readonly punctOpacityFactor: number;
  readonly quoteBarScaleY: number;
}

export const SETTLED_POSE: CuePose = {
  opacity: 1,
  scaleX: 1,
  scaleY: 1,
  offsetXRatio: 0,
  offsetYRatio: 0,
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

export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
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

export function hasExitSwoop(mode: MotionMode): boolean {
  return mode === "glide-left" || mode === "flow-up" || mode === "arc";
}

const EMPHASIS_RE = /(?:!|^[A-Z0-9]{2,}[.,!?;:]*$)/;

/**
 * Computes the deterministic visual pose for a cue at normalized progress `t ∈ [0, 1]`.
 * Caps entrance/exit windows in real milliseconds so high-WPM reading stays crisp and readable
 * while honoring Disney's Slow In/Out, Arcs, Squash & Stretch, Secondary Action, and Anticipation.
 */
export function computeCuePose(
  cue: TokenCue | null,
  cueProgress: number,
  cueDurationMs: number,
  motionMode: MotionMode,
  prevInQuote = false,
): CuePose {
  if (motionMode === "instant" || !cue) {
    return SETTLED_POSE;
  }

  const t = clamp01(cueProgress);
  const safeDuration = Math.max(40, cueDurationMs);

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

  const isHeading = cue.kind === "heading";
  const enterWindowMs = isHeading ? 140 : hasExitSwoop(motionMode) ? 105 : 95;
  const exitWindowMs = hasExitSwoop(motionMode) ? 85 : 55;

  const enterFraction = Math.min(0.38, Math.max(0.14, enterWindowMs / safeDuration));
  const exitFraction = Math.min(0.28, Math.max(0.1, exitWindowMs / safeDuration));
  const exitStart = Math.max(enterFraction + 0.12, 1 - exitFraction);

  const enterT = clamp01(t / enterFraction);
  const exitT = t > exitStart ? clamp01((t - exitStart) / (1 - exitStart)) : 0;

  const easedEnter = easeOutCubic(enterT);
  const isEmphatic = cue.kind === "word" && EMPHASIS_RE.test(cue.word.text);

  // Secondary Action: outer punctuation settles slightly after the word core.
  const punctT = clamp01((t - enterFraction * 0.18) / enterFraction);
  const easedPunct = easeOutCubic(punctT);
  let punctOffsetRatio = (1 - easedPunct) * 0.08;
  const punctOpacityFactor = 0.35 + 0.65 * easedPunct;

  let opacity = 0.2 + 0.8 * easedEnter;
  let scaleX = 1;
  let scaleY = 1;
  let offsetXRatio = 0;
  let offsetYRatio = 0;

  switch (motionMode) {
    case "rise": {
      const scaleEase = isEmphatic ? easeOutBack(enterT, 1.55) : easedEnter;
      const startScale = isHeading ? 0.96 : isEmphatic ? 0.88 : 0.94;
      const scale = startScale + (1 - startScale) * scaleEase;
      scaleX = scale;
      scaleY = scale;
      offsetYRatio = (1 - easedEnter) * 0.08;

      if (exitT > 0 && safeDuration >= 200) {
        const exitEase = easeInQuad(exitT);
        opacity *= 1 - 0.18 * exitEase;
        scaleX *= 1 - 0.015 * exitEase;
        scaleY *= 1 - 0.015 * exitEase;
        offsetYRatio -= 0.02 * exitEase;
      }
      break;
    }

    case "glide-left": {
      // Pops in from the right, holds crisp at center, swoops smoothly out to the left.
      const popEase = easeOutBack(enterT, isEmphatic ? 1.5 : 0.9);
      const scale = 0.9 + 0.1 * popEase;
      scaleX = scale;
      scaleY = scale;
      offsetXRatio = (1 - easedEnter) * 0.18;
      opacity = 0.15 + 0.85 * easedEnter;

      if (exitT > 0) {
        const exitEase = easeInCubic(exitT);
        offsetXRatio = -0.22 * exitEase;
        opacity *= 1 - 0.88 * exitEase;
        scaleX *= 1 - 0.05 * exitEase;
        scaleY *= 1 - 0.05 * exitEase;
        punctOffsetRatio += 0.06 * exitEase;
      }
      break;
    }

    case "flow-up": {
      // Rises in from the bottom, settles cleanly, then sweeps out through the top.
      const scale = 0.94 + 0.06 * easedEnter;
      scaleX = scale;
      scaleY = scale;
      offsetYRatio = (1 - easedEnter) * 0.24;
      opacity = 0.15 + 0.85 * easedEnter;

      if (exitT > 0) {
        const exitEase = easeInCubic(exitT);
        offsetYRatio = -0.26 * exitEase;
        opacity *= 1 - 0.88 * exitEase;
      }
      break;
    }

    case "pop": {
      // Volume-conserving Squash & Stretch snap at center with subtle overshoot.
      const overshoot = easeOutBack(enterT, isEmphatic ? 1.9 : 1.5);
      const squashPhase = Math.sin(enterT * Math.PI);
      const baseScale = 0.78 + 0.22 * overshoot;
      scaleX = baseScale * (1 - 0.14 * squashPhase);
      scaleY = baseScale * (1 + 0.15 * squashPhase);
      opacity = 0.25 + 0.75 * easedEnter;

      if (exitT > 0 && safeDuration >= 200) {
        const exitEase = easeInQuad(exitT);
        scaleX *= 1 - 0.06 * exitEase;
        scaleY *= 1 - 0.06 * exitEase;
        opacity *= 1 - 0.28 * exitEase;
      }
      break;
    }

    case "arc": {
      // Curved trajectory: swings along a parabolic arc from bottom-right to center, then up-left.
      const enterRemain = 1 - easedEnter;
      offsetXRatio = enterRemain * 0.14;
      // Independent Y curve drops slightly below baseline mid-flight for an organic arc.
      offsetYRatio = enterRemain * 0.12 + Math.sin(enterT * Math.PI) * 0.04;
      const scale = 0.92 + 0.08 * easedEnter;
      scaleX = scale;
      scaleY = scale;
      opacity = 0.18 + 0.82 * easedEnter;

      if (exitT > 0) {
        const exitEase = easeInCubic(exitT);
        offsetXRatio = -0.18 * exitEase;
        offsetYRatio = -0.14 * easeInQuad(exitT);
        opacity *= 1 - 0.88 * exitEase;
        scaleX *= 1 - 0.04 * exitEase;
        scaleY *= 1 - 0.04 * exitEase;
      }
      break;
    }
  }

  return {
    opacity,
    scaleX,
    scaleY,
    offsetXRatio,
    offsetYRatio,
    punctOffsetRatio,
    punctOpacityFactor,
    quoteBarScaleY,
  };
}
