import { describe, expect, it } from "vitest";
import { computeCuePose, easeOutBack, easeOutCubic, SETTLED_POSE } from "./motion.ts";
import type { TokenCue } from "./types.ts";

const SAMPLE_WORD_CUE: TokenCue = {
  kind: "word",
  weight: 1.0,
  word: {
    text: "hello,",
    leadingPunct: "",
    core: "hello",
    trailingPunct: ",",
    orpIndex: 1,
    inQuote: false,
    inParenthetical: false,
    emphasis: "none",
  },
};

const EMPHATIC_CUE: TokenCue = {
  kind: "word",
  weight: 1.35,
  word: {
    text: "GO!",
    leadingPunct: "",
    core: "GO",
    trailingPunct: "!",
    orpIndex: 1,
    inQuote: true,
    inParenthetical: false,
    emphasis: "none",
  },
};

describe("easing curves", () => {
  it("clamps and maps endpoints accurately", () => {
    expect(easeOutCubic(-0.2)).toBe(0);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(1.5)).toBe(1);
    expect(easeOutBack(0)).toBeCloseTo(0, 5);
    expect(easeOutBack(1)).toBeCloseTo(1, 5);
    // Overshoots above 1 before settling.
    expect(easeOutBack(0.6)).toBeGreaterThan(1);
  });
});

describe("computeCuePose", () => {
  it("returns settled pose when kinetic motion is disabled", () => {
    expect(computeCuePose(SAMPLE_WORD_CUE, 0, 250, false)).toEqual(SETTLED_POSE);
  });

  it("animates entrance opacity, upward settle, and overlapping punctuation lag", () => {
    const start = computeCuePose(SAMPLE_WORD_CUE, 0, 250, true);
    const mid = computeCuePose(SAMPLE_WORD_CUE, 0.5, 250, true);

    expect(start.opacity).toBeLessThan(0.5);
    expect(start.translateYRatio).toBeGreaterThan(0.1);
    expect(start.punctOffsetRatio).toBeGreaterThan(0);

    expect(mid.opacity).toBe(1);
    expect(mid.scale).toBe(1);
    expect(mid.translateYRatio).toBe(0);
    expect(mid.punctOffsetRatio).toBe(0);
  });

  it("applies overshoot scale to emphatic words and smooth quote bar entry", () => {
    const early = computeCuePose(EMPHATIC_CUE, 0.16, 338, true, false);
    const continuedQuote = computeCuePose(EMPHATIC_CUE, 0.05, 338, true, true);

    expect(early.quoteBarScaleY).toBeLessThan(1);
    expect(continuedQuote.quoteBarScaleY).toBe(1);
  });
});
