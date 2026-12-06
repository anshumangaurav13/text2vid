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
    expect(easeOutBack(0.6)).toBeGreaterThan(1);
  });
});

describe("computeCuePose", () => {
  it("returns settled pose when motionMode is instant", () => {
    expect(computeCuePose(SAMPLE_WORD_CUE, 0, 250, "instant")).toEqual(SETTLED_POSE);
  });

  it("animates entrance opacity, upward settle, and overlapping punctuation lag in rise mode", () => {
    const start = computeCuePose(SAMPLE_WORD_CUE, 0, 250, "rise");
    const mid = computeCuePose(SAMPLE_WORD_CUE, 0.5, 250, "rise");

    expect(start.opacity).toBeLessThan(0.5);
    expect(start.offsetYRatio).toBeGreaterThan(0.05);
    expect(start.punctOffsetRatio).toBeGreaterThan(0);

    expect(mid.opacity).toBe(1);
    expect(mid.scaleX).toBe(1);
    expect(mid.scaleY).toBe(1);
    expect(mid.offsetYRatio).toBe(0);
    expect(mid.punctOffsetRatio).toBe(0);
  });

  it("pops in from right and swoops out left in glide-left mode", () => {
    const enter = computeCuePose(SAMPLE_WORD_CUE, 0.05, 300, "glide-left");
    const hold = computeCuePose(SAMPLE_WORD_CUE, 0.5, 300, "glide-left");
    const exit = computeCuePose(SAMPLE_WORD_CUE, 0.96, 300, "glide-left");

    expect(enter.offsetXRatio).toBeGreaterThan(0.1);
    expect(hold.offsetXRatio).toBe(0);
    expect(hold.opacity).toBe(1);
    expect(exit.offsetXRatio).toBeLessThan(-0.08);
    expect(exit.opacity).toBeLessThan(0.5);
  });

  it("moves bottom to top in flow-up mode and curves in arc mode", () => {
    const flowEnter = computeCuePose(SAMPLE_WORD_CUE, 0.05, 300, "flow-up");
    const flowExit = computeCuePose(SAMPLE_WORD_CUE, 0.96, 300, "flow-up");
    expect(flowEnter.offsetYRatio).toBeGreaterThan(0.1);
    expect(flowExit.offsetYRatio).toBeLessThan(-0.1);

    const arcEnter = computeCuePose(SAMPLE_WORD_CUE, 0.15, 300, "arc");
    const arcExit = computeCuePose(SAMPLE_WORD_CUE, 0.96, 300, "arc");
    expect(arcEnter.offsetXRatio).toBeGreaterThan(0);
    expect(arcEnter.offsetYRatio).toBeGreaterThan(0);
    expect(arcExit.offsetXRatio).toBeLessThan(0);
    expect(arcExit.offsetYRatio).toBeLessThan(0);
  });

  it("applies squash/stretch in pop mode and smooth quote bar entry", () => {
    const popEarly = computeCuePose(EMPHATIC_CUE, 0.16, 338, "pop", false);
    const continuedQuote = computeCuePose(EMPHATIC_CUE, 0.05, 338, "rise", true);

    expect(popEarly.scaleX).not.toBe(popEarly.scaleY);
    expect(popEarly.quoteBarScaleY).toBeLessThan(1);
    expect(continuedQuote.quoteBarScaleY).toBe(1);
  });
});
