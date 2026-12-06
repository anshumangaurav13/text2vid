import { describe, expect, it } from "vitest";
import {
  computeOrpIndex,
  countTotalFrames,
  countWords,
  formatDuration,
  resolveCueAtFrame,
  tokenizeScript,
} from "./tokenizer.ts";

describe("computeOrpIndex", () => {
  it("computes focal index by word length ignoring leading punctuation", () => {
    expect(computeOrpIndex("a")).toBe(0);
    expect(computeOrpIndex("to")).toBe(1);
    expect(computeOrpIndex("hello")).toBe(1);
    expect(computeOrpIndex("script.")).toBe(2);
    expect(computeOrpIndex("demonstrate")).toBe(3);
    expect(computeOrpIndex('"hello"')).toBe(2);
  });
});

describe("tokenizeScript", () => {
  it("inserts pause cues on punctuation and newlines when enabled", () => {
    const cues = tokenizeScript("Hello, world.\nNext", true);
    expect(cues).toEqual([
      { kind: "word", text: "Hello,", orpIndex: 1, frames: 1 },
      { kind: "pause", frames: 1 },
      { kind: "word", text: "world.", orpIndex: 1, frames: 1 },
      { kind: "pause", frames: 1 },
      { kind: "word", text: "Next", orpIndex: 1, frames: 1 },
    ]);
    expect(countWords(cues)).toBe(3);
    expect(countTotalFrames(cues)).toBe(5);
  });

  it("omits pause cues when punctuationPauses is false", () => {
    const cues = tokenizeScript("Hello, world.\nNext", false);
    expect(cues).toHaveLength(3);
    expect(cues.every((cue) => cue.kind === "word")).toBe(true);
  });

  it("handles blank and whitespace-only input cleanly", () => {
    expect(tokenizeScript("   \n\t  ", true)).toEqual([]);
    expect(countTotalFrames([])).toBe(0);
  });
});

describe("resolveCueAtFrame", () => {
  it("resolves valid frame indices and returns null out of bounds", () => {
    const cues = tokenizeScript("One. Two", true);
    expect(resolveCueAtFrame(cues, 0)?.cue).toMatchObject({ kind: "word", text: "One." });
    expect(resolveCueAtFrame(cues, 1)?.cue).toEqual({ kind: "pause", frames: 1 });
    expect(resolveCueAtFrame(cues, 2)?.cue).toMatchObject({ kind: "word", text: "Two" });
    expect(resolveCueAtFrame(cues, 3)).toBeNull();
    expect(resolveCueAtFrame(cues, -1)).toBeNull();
  });
});

describe("formatDuration", () => {
  it("formats seconds cleanly", () => {
    expect(formatDuration(20, 4)).toBe("5.0s");
    expect(formatDuration(0, 4)).toBe("0.0s");
  });
});
