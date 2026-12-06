import { describe, expect, it } from "vitest";
import {
  computeCueDurationMs,
  computeTotalDurationMs,
  countWords,
  formatDurationMs,
  splitWordParts,
  tokenizeScript,
} from "./tokenizer.ts";

describe("splitWordParts", () => {
  it("strips leading/trailing punctuation and computes ORP on the word core", () => {
    expect(splitWordParts("“Wait—")).toEqual({
      leadingPunct: "“",
      core: "Wait",
      trailingPunct: "—",
      orpIndex: 2,
    });
    expect(splitWordParts("‘hello’")).toEqual({
      leadingPunct: "‘",
      core: "hello",
      trailingPunct: "’",
      orpIndex: 2,
    });
    expect(splitWordParts("(aside.)")).toEqual({
      leadingPunct: "(",
      core: "aside",
      trailingPunct: ".)",
      orpIndex: 2,
    });
  });
});

describe("tokenizeScript", () => {
  it("splits inline em-dashes and double-hyphens into weighted clause tokens", () => {
    const cues = tokenizeScript("wait—really? test--now", "natural");
    const words = cues.filter((c) => c.kind === "word").map((c) => c.word.text);
    expect(words).toEqual(["wait—", "really?", "test--", "now"]);
    expect(cues[0]).toMatchObject({ kind: "word", weight: 1.45 });
    expect(cues[1]).toMatchObject({ kind: "pause", reason: "clause", weight: 0.4 });
    expect(cues[2]).toMatchObject({ kind: "word", weight: 1.55 });
    expect(cues[3]).toMatchObject({ kind: "pause", reason: "sentence", weight: 0.75 });
  });

  it("merges standalone spaced dashes and ellipses onto the preceding word", () => {
    const cues = tokenizeScript("pivot — and linger ...", "natural");
    const words = cues.filter((c) => c.kind === "word").map((c) => c.word.text);
    expect(words).toEqual(["pivot—", "and", "linger..."]);
  });

  it("splits long hyphenated compounds and alphabetic slashes while preserving short compounds and URLs", () => {
    const cues = tokenizeScript(
      "well-lit state-of-the-art input/output https://example.com/path 12/07/2026",
      "natural",
    );
    const words = cues.filter((c) => c.kind === "word").map((c) => c.word.text);
    expect(words).toEqual([
      "well-lit",
      "state-",
      "of-",
      "the-",
      "art",
      "input/",
      "output",
      "https://example.com/path",
      "12/07/2026",
    ]);
  });

  it("tracks quotation blocks accurately without tripping on apostrophes", () => {
    const cues = tokenizeScript('“Wait, don’t stop,” she said.', "natural", {
      longWordBoost: 0.25,
      clauseHold: 1.45,
      clauseGap: 0.35,
      sentenceHold: 1.35,
      sentenceGap: 0.75,
      paragraphGap: 1.5,
    });
    const words = cues.filter((c) => c.kind === "word");
    expect(words.map((w) => [w.word.text, w.word.inQuote])).toEqual([
      ["“Wait,", true],
      ["don’t", true],
      ["stop,”", true],
      ["she", false],
      ["said.", false],
    ]);
    // Pause inside quote retains inQuote=true; pause right after closing quote has inQuote=false.
    expect(cues[1]).toMatchObject({ kind: "pause", inQuote: true });
    expect(cues[4]).toMatchObject({ kind: "pause", inQuote: false });

    const singleQuoted = tokenizeScript('She said “yes” and "no".', "natural");
    const sqWords = singleQuoted.filter((c) => c.kind === "word");
    expect(sqWords.map((w) => [w.word.text, w.word.inQuote])).toEqual([
      ["She", false],
      ["said", false],
      ["“yes”", true],
      ["and", false],
      ['"no".', true],
    ]);
  });

  it("tracks parenthetical asides across multiple words", () => {
    const cues = tokenizeScript("Before (inside aside) after.", "natural");
    const words = cues.filter((c) => c.kind === "word");
    expect(words.map((w) => [w.word.text, w.word.inParenthetical])).toEqual([
      ["Before", false],
      ["(inside", true],
      ["aside)", true],
      ["after.", false],
    ]);
  });

  it("gives natural cadence longer pauses for sentences and paragraph breaks than uniform mode", () => {
    const text = "First sentence.\n\nSecond paragraph.";
    const natural = tokenizeScript(text, "natural");
    const uniform = tokenizeScript(text, "uniform");

    const paraPause = natural.find((c) => c.kind === "pause" && c.reason === "paragraph");
    expect(paraPause).toBeDefined();
    expect(computeCueDurationMs(paraPause!, 240)).toBeGreaterThan(250);
    expect(computeTotalDurationMs(natural, 240)).toBeGreaterThan(
      computeTotalDurationMs(uniform, 240),
    );
    expect(countWords(natural)).toBe(4);
    expect(formatDurationMs(1250)).toBe("1.3s");
  });

  it("parses Markdown headings, blockquotes, links, and inline emphasis cleanly", () => {
    const cues = tokenizeScript(
      "# Chapter One\n\n> She *quietly* read **bold words** and snake_case [here](https://example.com).",
      "natural",
    );

    expect(cues[0]).toMatchObject({
      kind: "heading",
      level: 1,
      text: "Chapter One",
    });

    const words = cues.filter((c) => c.kind === "word");
    expect(words.map((w) => [w.word.text, w.word.emphasis, w.word.inQuote])).toEqual([
      ["She", "none", true],
      ["quietly", "italic", true],
      ["read", "none", true],
      ["bold", "bold", true],
      ["words", "bold", true],
      ["and", "none", true],
      ["snake_case", "none", true],
      ["here.", "none", true],
    ]);
  });

  it("groups short adjacent words in phrase mode while respecting punctuation and bold emphasis", () => {
    const cues = tokenizeScript(
      "This is a sample text, with **bold** clarity.",
      "natural",
      undefined,
      "phrase",
    );
    const words = cues.filter((c) => c.kind === "word").map((c) => c.word.text);
    expect(words).toEqual(["This is a", "sample text,", "with", "bold", "clarity."]);
  });
});
