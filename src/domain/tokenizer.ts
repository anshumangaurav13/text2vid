import {
  DEFAULT_CADENCE_CONFIG,
  type CadenceConfig,
  type CadenceMode,
  type TokenCue,
  type WordMeta,
} from "./types.ts";

const LEADING_PUNCT_RE = /^([^\p{L}\p{N}]*)(.*)$/su;
const TRAILING_PUNCT_RE = /^(.*?)([^\p{L}\p{N}]*)$/su;

const STANDALONE_DASH_RE = /^(?:—|–|--)$/;
const STANDALONE_ELLIPSIS_RE = /^(?:\.\.\.|…)$/;

const INLINE_BREAK_SPLIT_RE = /(?<=[^\s])(—|–|--|\.\.\.|…)(?=[^\s])/g;

const OPENING_DOUBLE_QUOTE_RE = /[“«]/g;
const CLOSING_DOUBLE_QUOTE_RE = /[”»]/g;
const STRAIGHT_DOUBLE_QUOTE_RE = /"/g;
const OPENING_SINGLE_QUOTE_RE = /(?:^|[\s(\[{—–])([‘'])/g;
const CLOSING_SINGLE_QUOTE_RE = /([’'])(?=$|[\s.,!?;:)\]}—–])/g;

const CLAUSE_END_RE = /(?:,|;|:|—|–|--)[”’"')\]»]*$/;
const SENTENCE_END_RE = /(?:[.!?]|\.\.\.|…)[”’"')\]»]*$/;
const ALL_CAPS_RE = /^[\p{Lu}]{2,}$/u;
const NUMERIC_RE = /\d/;

export function computeCoreOrpIndex(core: string): number {
  if (core.length <= 1) {
    return 0;
  }
  if (core.length <= 5) {
    return 1;
  }
  if (core.length <= 9) {
    return 2;
  }
  if (core.length <= 13) {
    return 3;
  }
  return 4;
}

export function splitWordParts(token: string): {
  leadingPunct: string;
  core: string;
  trailingPunct: string;
  orpIndex: number;
} {
  if (token.length === 0) {
    return { leadingPunct: "", core: "", trailingPunct: "", orpIndex: 0 };
  }

  const leadMatch = token.match(LEADING_PUNCT_RE);
  const leadingPunct = leadMatch?.[1] ?? "";
  const restAfterLead = leadMatch?.[2] ?? token;

  if (restAfterLead.length === 0) {
    return {
      leadingPunct: "",
      core: token,
      trailingPunct: "",
      orpIndex: computeCoreOrpIndex(token),
    };
  }

  const trailMatch = restAfterLead.match(TRAILING_PUNCT_RE);
  const core = trailMatch?.[1] ?? restAfterLead;
  const trailingPunct = trailMatch?.[2] ?? "";

  if (core.length === 0) {
    return {
      leadingPunct: "",
      core: token,
      trailingPunct: "",
      orpIndex: computeCoreOrpIndex(token),
    };
  }

  const coreOrp = computeCoreOrpIndex(core);
  return {
    leadingPunct,
    core,
    trailingPunct,
    orpIndex: Math.min(token.length - 1, leadingPunct.length + coreOrp),
  };
}

function expandRawToken(raw: string): string[] {
  if (STANDALONE_DASH_RE.test(raw) || STANDALONE_ELLIPSIS_RE.test(raw)) {
    return [raw];
  }

  const withMarkers = raw.replace(INLINE_BREAK_SPLIT_RE, "$1\u0000");
  const dashSplit = withMarkers.split("\u0000").filter(Boolean);

  const result: string[] = [];
  for (const part of dashSplit) {
    if (part.includes("-") && !part.startsWith("-") && !part.endsWith("-") && part.length > 11) {
      const segments = part.split("-");
      if (segments.length >= 2 && segments.every((s) => s.length > 0)) {
        for (let i = 0; i < segments.length; i++) {
          result.push(i < segments.length - 1 ? `${segments[i]}-` : segments[i]!);
        }
        continue;
      }
    }

    if (
      part.includes("/") &&
      !part.includes("://") &&
      !/\d/.test(part) &&
      part.length > 10
    ) {
      const slashParts = part.split("/");
      if (slashParts.length === 2 && slashParts[0]!.length > 0 && slashParts[1]!.length > 0) {
        result.push(`${slashParts[0]}/`, slashParts[1]!);
        continue;
      }
    }

    result.push(part);
  }

  return result;
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function computeWordWeight(
  core: string,
  trailingPunct: string,
  config: CadenceConfig,
): number {
  let weight = 1.0;

  if (core.length > 6 && config.longWordBoost > 0) {
    const ratio = Math.min(1, (core.length - 6) / 8);
    weight += config.longWordBoost * ratio;
  } else if ((ALL_CAPS_RE.test(core) || NUMERIC_RE.test(core)) && config.longWordBoost > 0) {
    weight += config.longWordBoost * 0.4;
  }

  if (SENTENCE_END_RE.test(trailingPunct)) {
    weight = Math.max(weight, config.sentenceHold);
  } else if (CLAUSE_END_RE.test(trailingPunct)) {
    weight = Math.max(weight, config.clauseHold);
  }

  return weight;
}

export function tokenizeScript(
  rawText: string,
  cadenceMode: CadenceMode,
  cadenceConfig: CadenceConfig = DEFAULT_CADENCE_CONFIG,
): readonly TokenCue[] {
  const cues: TokenCue[] = [];
  const paragraphs = rawText.split(/\r?\n\s*\r?\n/);

  let doubleQuoteOpen = false;
  let singleQuoteOpen = false;
  let parenDepth = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const paragraph = paragraphs[pIdx] ?? "";
    const lines = paragraph.split(/\r?\n/);
    let paragraphHasWords = false;

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx] ?? "";
      const rawTokens = line.trim().split(/\s+/).filter(Boolean);
      const expanded: string[] = [];

      for (const raw of rawTokens) {
        for (const piece of expandRawToken(raw)) {
          if (
            (STANDALONE_DASH_RE.test(piece) || STANDALONE_ELLIPSIS_RE.test(piece)) &&
            expanded.length > 0
          ) {
            const prev = expanded[expanded.length - 1]!;
            expanded[expanded.length - 1] = `${prev}${piece === "--" ? "—" : piece}`;
          } else {
            expanded.push(piece);
          }
        }
      }

      for (const token of expanded) {
        paragraphHasWords = true;

        const opensDouble = countMatches(token, OPENING_DOUBLE_QUOTE_RE);
        const closesDouble = countMatches(token, CLOSING_DOUBLE_QUOTE_RE);
        const straightDoubles = countMatches(token, STRAIGHT_DOUBLE_QUOTE_RE);

        const opensParen = countMatches(token, /[(\[]/g);
        const closesParen = countMatches(token, /[)\]]/g);

        const opensSingle =
          token.startsWith("'") || token.startsWith("‘")
            ? 1
            : countMatches(token, OPENING_SINGLE_QUOTE_RE);
        const closesSingle =
          (token.endsWith("'") || token.endsWith("’")) && !token.endsWith("s'")
            ? 1
            : countMatches(token, CLOSING_SINGLE_QUOTE_RE);

        const hadOpeningDouble =
          opensDouble > 0 ||
          straightDoubles >= 2 ||
          (!doubleQuoteOpen && straightDoubles % 2 === 1);
        const hadOpeningSingle = opensSingle > 0 && !singleQuoteOpen;

        const inQuoteBefore = doubleQuoteOpen || singleQuoteOpen;
        const tokenInQuote = inQuoteBefore || hadOpeningDouble || hadOpeningSingle;
        const tokenInParen = parenDepth > 0 || opensParen > 0;

        const parts = splitWordParts(token);
        const word: WordMeta = {
          text: token,
          leadingPunct: parts.leadingPunct,
          core: parts.core,
          trailingPunct: parts.trailingPunct,
          orpIndex: parts.orpIndex,
          inQuote: tokenInQuote,
          inParenthetical: tokenInParen,
        };

        cues.push({
          kind: "word",
          word,
          weight:
            cadenceMode === "natural"
              ? computeWordWeight(parts.core, parts.trailingPunct, cadenceConfig)
              : 1.0,
        });

        if (opensDouble > 0 || closesDouble > 0) {
          if (opensDouble > closesDouble) {
            doubleQuoteOpen = true;
          } else if (closesDouble > opensDouble) {
            doubleQuoteOpen = false;
          }
        } else if (straightDoubles % 2 === 1) {
          doubleQuoteOpen = !doubleQuoteOpen;
        }

        if (opensSingle > closesSingle) {
          singleQuoteOpen = true;
        } else if (closesSingle > opensSingle) {
          singleQuoteOpen = false;
        }

        parenDepth = Math.max(0, parenDepth + opensParen - closesParen);

        const quoteForPause = doubleQuoteOpen || singleQuoteOpen;

        if (SENTENCE_END_RE.test(token)) {
          const gapWeight = cadenceMode === "natural" ? cadenceConfig.sentenceGap : 1.0;
          if (gapWeight > 0) {
            cues.push({
              kind: "pause",
              reason: "sentence",
              weight: gapWeight,
              inQuote: quoteForPause,
            });
          }
        } else if (CLAUSE_END_RE.test(token)) {
          const gapWeight = cadenceMode === "natural" ? cadenceConfig.clauseGap : 1.0;
          if (gapWeight > 0) {
            cues.push({
              kind: "pause",
              reason: "clause",
              weight: gapWeight,
              inQuote: quoteForPause,
            });
          }
        }
      }

      if (expanded.length > 0 && lIdx < lines.length - 1) {
        const last = cues[cues.length - 1];
        const lineGapWeight = cadenceMode === "natural" ? cadenceConfig.clauseGap : 1.0;
        if (last && last.kind !== "pause" && lineGapWeight > 0) {
          cues.push({
            kind: "pause",
            reason: "clause",
            weight: lineGapWeight,
            inQuote: doubleQuoteOpen || singleQuoteOpen,
          });
        }
      }
    }

    if (paragraphHasWords && pIdx < paragraphs.length - 1) {
      const paraGapWeight = cadenceMode === "natural" ? cadenceConfig.paragraphGap : 1.0;
      if (paraGapWeight > 0) {
        const last = cues[cues.length - 1];
        if (last && last.kind === "pause") {
          cues[cues.length - 1] = {
            kind: "pause",
            reason: "paragraph",
            weight: paraGapWeight,
            inQuote: doubleQuoteOpen || singleQuoteOpen,
          };
        } else {
          cues.push({
            kind: "pause",
            reason: "paragraph",
            weight: paraGapWeight,
            inQuote: doubleQuoteOpen || singleQuoteOpen,
          });
        }
      }
    }
  }

  return cues;
}

export function computeCueDurationMs(cue: TokenCue, wpm: number): number {
  const safeWpm = Math.max(1, wpm);
  const baseMs = 60_000 / safeWpm;
  return Math.max(20, Math.round(baseMs * cue.weight));
}

export function computeTotalDurationMs(cues: readonly TokenCue[], wpm: number): number {
  let total = 0;
  for (const cue of cues) {
    total += computeCueDurationMs(cue, wpm);
  }
  return total;
}

export function computeElapsedMsBeforeCue(
  cues: readonly TokenCue[],
  cueIndex: number,
  wpm: number,
): number {
  let elapsed = 0;
  const limit = Math.min(cueIndex, cues.length);
  for (let i = 0; i < limit; i++) {
    elapsed += computeCueDurationMs(cues[i]!, wpm);
  }
  return elapsed;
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

export function formatDurationMs(ms: number): string {
  if (ms <= 0) {
    return "0.0s";
  }
  return `${(ms / 1000).toFixed(1)}s`;
}
