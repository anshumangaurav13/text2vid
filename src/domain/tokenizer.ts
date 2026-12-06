import type { TokenCue } from "./types.ts";

const LEADING_PUNCTUATION = /^[^\p{L}\p{N}]+/u;
const TRAILING_PUNCTUATION = /[^\p{L}\p{N}]+$/u;
const PAUSE_PUNCTUATION = /[.,!?;:]["')\]]*$/;

export function computeOrpIndex(word: string): number {
  if (word.length <= 1) {
    return 0;
  }
  const leadingMatch = word.match(LEADING_PUNCTUATION);
  const trailingMatch = word.match(TRAILING_PUNCTUATION);
  const offset = leadingMatch ? leadingMatch[0].length : 0;
  const trailing = trailingMatch ? trailingMatch[0].length : 0;
  const coreLength = Math.max(1, word.length - offset - trailing);

  let coreIndex: number;
  if (coreLength <= 1) {
    coreIndex = 0;
  } else if (coreLength <= 5) {
    coreIndex = 1;
  } else if (coreLength <= 9) {
    coreIndex = 2;
  } else if (coreLength <= 13) {
    coreIndex = 3;
  } else {
    coreIndex = 4;
  }

  return Math.min(word.length - 1, offset + coreIndex);
}

export function tokenizeScript(
  rawText: string,
  punctuationPauses: boolean,
): readonly TokenCue[] {
  const cues: TokenCue[] = [];
  const lines = rawText.split(/\r?\n/);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx] ?? "";
    const words = line.trim().split(/\s+/).filter(Boolean);

    for (const word of words) {
      cues.push({
        kind: "word",
        text: word,
        orpIndex: computeOrpIndex(word),
        frames: 1,
      });

      if (punctuationPauses && PAUSE_PUNCTUATION.test(word)) {
        cues.push({ kind: "pause", frames: 1 });
      }
    }

    if (punctuationPauses && words.length > 0 && lineIdx < lines.length - 1) {
      const lastCue = cues[cues.length - 1];
      if (lastCue && lastCue.kind !== "pause") {
        cues.push({ kind: "pause", frames: 1 });
      }
    }
  }

  return cues;
}

export function countTotalFrames(cues: readonly TokenCue[]): number {
  let total = 0;
  for (const cue of cues) {
    total += cue.frames;
  }
  return total;
}

export function countWords(cues: readonly TokenCue[]): number {
  let total = 0;
  for (const cue of cues) {
    if (cue.kind === "word") {
      total += 1;
    }
  }
  return total;
}

export interface ResolvedFrame {
  readonly cue: TokenCue;
  readonly cueIndex: number;
}

export function resolveCueAtFrame(
  cues: readonly TokenCue[],
  frameIndex: number,
): ResolvedFrame | null {
  if (frameIndex < 0) {
    return null;
  }

  let cursor = 0;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    if (frameIndex < cursor + cue.frames) {
      return { cue, cueIndex: i };
    }
    cursor += cue.frames;
  }

  return null;
}

export function formatDuration(totalFrames: number, fps: number): string {
  if (totalFrames <= 0 || fps <= 0) {
    return "0.0s";
  }
  const seconds = totalFrames / fps;
  return `${seconds.toFixed(1)}s`;
}
