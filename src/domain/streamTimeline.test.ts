import { describe, expect, it } from "vitest";
import {
  buildStreamTimeline,
  interpolateAnchors,
  resolveActiveLanePosition,
} from "./streamTimeline.ts";
import { tokenizeScript } from "./tokenizer.ts";

describe("buildStreamTimeline", () => {
  it("groups cues into timed paragraphs with transition windows", () => {
    const cues = tokenizeScript("First paragraph.\n\nSecond paragraph.", "natural");
    const timeline = buildStreamTimeline(cues, 240);

    expect(timeline.paragraphs).toHaveLength(2);
    expect(timeline.transitions).toHaveLength(1);
    expect(timeline.paragraphs[0]!.tokens).toHaveLength(2);
    expect(timeline.paragraphs[1]!.tokens).toHaveLength(2);
    expect(timeline.totalDurationMs).toBeGreaterThan(0);

    const tr = timeline.transitions[0]!;
    expect(resolveActiveLanePosition(timeline, tr.startMs - 10)).toBe(0);
    const midLane = resolveActiveLanePosition(timeline, (tr.startMs + tr.endMs) / 2);
    expect(midLane).toBeGreaterThan(0.3);
    expect(midLane).toBeLessThan(1);
    expect(resolveActiveLanePosition(timeline, tr.endMs + 10)).toBe(1);
  });
});

describe("interpolateAnchors", () => {
  it("interpolates linearly across anchors and clamps endpoints", () => {
    const anchors = [
      { timeMs: 0, value: -100 },
      { timeMs: 200, value: 0 },
      { timeMs: 600, value: 200 },
    ];
    expect(interpolateAnchors(anchors, -50)).toBe(-100);
    expect(interpolateAnchors(anchors, 100)).toBe(-50);
    expect(interpolateAnchors(anchors, 400)).toBe(100);
    expect(interpolateAnchors(anchors, 900)).toBe(200);
  });
});
