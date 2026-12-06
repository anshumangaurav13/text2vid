import {
  DEFAULT_CADENCE_CONFIG,
  type CadenceConfig,
  type CadenceMode,
  type TextEmphasis,
  type TokenCue,
  type UnitMode,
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

const MD_HEADING_RE = /^(#{1,3})\s+(.+?)\s*#*$/;
const MD_BLOCKQUOTE_RE = /^>\s?(.*)$/;
const MD_LIST_PREFIX_RE = /^(?:[-*+]\s+|\d+[.)]\s+)/;
const MD_LINK_RE = /\[([^\]]+)\]\((?:[^)\s]+)\)/g;

interface StyledRun {
  readonly text: string;
  readonly emphasis: TextEmphasis;
}

interface RawStyledToken {
  readonly text: string;
  readonly emphasis: TextEmphasis;
}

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

function combineEmphasis(a: TextEmphasis, b: TextEmphasis): TextEmphasis {
  if (a === b) {
    return a;
  }
  if (a === "none") {
    return b;
  }
  if (b === "none") {
    return a;
  }
  return "bold-italic";
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) {
    return true;
  }
  return !/[\p{L}\p{N}]/u.test(ch);
}

/**
 * Parses standard inline Markdown (`***bold italic***`, `**bold**`, `__bold__`, `*italic*`, `_italic_`,
 * `[label](url)`, inline `` `code` ``, and backslash escapes) into styled runs.
 */
export function parseInlineMarkdown(line: string): readonly StyledRun[] {
  const cleaned = line.replace(MD_LINK_RE, "$1");
  const runs: StyledRun[] = [];
  let buffer = "";
  let i = 0;

  const flushBuffer = (emphasis: TextEmphasis = "none") => {
    if (buffer.length > 0) {
      runs.push({ text: buffer, emphasis });
      buffer = "";
    }
  };

  while (i < cleaned.length) {
    const ch = cleaned[i]!;

    if (ch === "\\" && i + 1 < cleaned.length) {
      buffer += cleaned[i + 1];
      i += 2;
      continue;
    }

    if (ch === "`") {
      const closeIdx = cleaned.indexOf("`", i + 1);
      if (closeIdx > i + 1) {
        flushBuffer();
        runs.push({ text: cleaned.slice(i + 1, closeIdx), emphasis: "none" });
        i = closeIdx + 1;
        continue;
      }
    }

    if (ch === "*" || ch === "_") {
      let count = 1;
      while (cleaned[i + count] === ch && count < 3) {
        count++;
      }

      // CommonMark: underscores inside alphanumeric words (like snake_case) do not open emphasis.
      if (ch === "_" && !isWordBoundaryChar(cleaned[i - 1])) {
        buffer += cleaned.slice(i, i + count);
        i += count;
        continue;
      }

      const delimiter = ch.repeat(count);
      let searchFrom = i + count;
      let closeIdx = -1;

      while (searchFrom < cleaned.length) {
        const candidate = cleaned.indexOf(delimiter, searchFrom);
        if (candidate === -1) {
          break;
        }
        if (cleaned[candidate - 1] === "\\") {
          searchFrom = candidate + 1;
          continue;
        }
        if (ch === "_" && !isWordBoundaryChar(cleaned[candidate + count])) {
          searchFrom = candidate + 1;
          continue;
        }
        // Require non-whitespace immediately inside opening/closing delimiters (CommonMark flanking).
        const afterOpen = cleaned[i + count];
        const beforeClose = cleaned[candidate - 1];
        if (afterOpen && !/\s/.test(afterOpen) && beforeClose && !/\s/.test(beforeClose)) {
          closeIdx = candidate;
          break;
        }
        searchFrom = candidate + 1;
      }

      if (closeIdx > i + count) {
        flushBuffer();
        const inner = cleaned.slice(i + count, closeIdx);
        const spanEmphasis: TextEmphasis =
          count === 3 ? "bold-italic" : count === 2 ? "bold" : "italic";
        for (const sub of parseInlineMarkdown(inner)) {
          runs.push({
            text: sub.text,
            emphasis: combineEmphasis(sub.emphasis, spanEmphasis),
          });
        }
        i = closeIdx + count;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  flushBuffer();
  return runs;
}

function stripMarkdownToPlainText(line: string): string {
  return parseInlineMarkdown(line)
    .map((r) => r.text)
    .join("");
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

function tokenizeStyledLine(line: string): RawStyledToken[] {
  const runs = parseInlineMarkdown(line);
  const tokens: RawStyledToken[] = [];

  for (const run of runs) {
    // Preserve leading/trailing space awareness so `word**bold**` doesn't accidentally split if joined,
    // while whitespace cleanly separates words.
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (part.length === 0 || /^\s+$/.test(part)) {
        continue;
      }
      for (const piece of expandRawToken(part)) {
        if (
          (STANDALONE_DASH_RE.test(piece) || STANDALONE_ELLIPSIS_RE.test(piece)) &&
          tokens.length > 0
        ) {
          const prev = tokens[tokens.length - 1]!;
          tokens[tokens.length - 1] = {
            text: `${prev.text}${piece === "--" ? "—" : piece}`,
            emphasis: prev.emphasis,
          };
        } else {
          tokens.push({ text: piece, emphasis: run.emphasis });
        }
      }
    }
  }

  return tokens;
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function computeWordWeight(
  core: string,
  trailingPunct: string,
  emphasis: TextEmphasis,
  config: CadenceConfig,
): number {
  let weight = 1.0;

  if (core.length > 6 && config.longWordBoost > 0) {
    const ratio = Math.min(1, (core.length - 6) / 8);
    weight += config.longWordBoost * ratio;
  } else if ((ALL_CAPS_RE.test(core) || NUMERIC_RE.test(core)) && config.longWordBoost > 0) {
    weight += config.longWordBoost * 0.4;
  }

  if (emphasis === "bold" || emphasis === "bold-italic") {
    weight = Math.max(weight, 1.15);
  }

  if (SENTENCE_END_RE.test(trailingPunct)) {
    weight = Math.max(weight, config.sentenceHold);
  } else if (CLAUSE_END_RE.test(trailingPunct)) {
    weight = Math.max(weight, config.clauseHold);
  }

  return weight;
}

function applyPhraseChunking(
  cues: readonly TokenCue[],
  cadenceMode: CadenceMode,
  config: CadenceConfig,
): readonly TokenCue[] {
  const out: TokenCue[] = [];
  let i = 0;

  while (i < cues.length) {
    const current = cues[i]!;
    if (current.kind !== "word") {
      out.push(current);
      i += 1;
      continue;
    }

    // Keep bold emphasis words or clause/sentence-ending words standalone so beats stay crisp.
    if (
      current.word.emphasis === "bold" ||
      current.word.emphasis === "bold-italic" ||
      CLAUSE_END_RE.test(current.word.text) ||
      SENTENCE_END_RE.test(current.word.text)
    ) {
      out.push(current);
      i += 1;
      continue;
    }

    let combinedText = current.word.text;
    let wordCount = 1;
    let endIdx = i;
    let lastWord = current.word;

    while (wordCount < 3 && endIdx + 1 < cues.length) {
      const next = cues[endIdx + 1]!;
      if (next.kind !== "word") {
        break;
      }
      if (
        next.word.inQuote !== current.word.inQuote ||
        next.word.inParenthetical !== current.word.inParenthetical ||
        next.word.emphasis !== current.word.emphasis
      ) {
        break;
      }
      const nextLen = combinedText.length + 1 + next.word.text.length;
      if (nextLen > 13 || (wordCount >= 2 && next.word.core.length >= 6)) {
        break;
      }

      combinedText = `${combinedText} ${next.word.text}`;
      wordCount += 1;
      endIdx += 1;
      lastWord = next.word;

      if (
        CLAUSE_END_RE.test(next.word.text) ||
        SENTENCE_END_RE.test(next.word.text)
      ) {
        break;
      }
    }

    if (wordCount === 1) {
      out.push(current);
      i += 1;
      continue;
    }

    const parts = splitWordParts(combinedText);
    const mergedWord: WordMeta = {
      text: combinedText,
      leadingPunct: parts.leadingPunct,
      core: parts.core,
      trailingPunct: parts.trailingPunct,
      orpIndex: parts.orpIndex,
      inQuote: current.word.inQuote,
      inParenthetical: current.word.inParenthetical,
      emphasis: current.word.emphasis,
    };

    let weight = 1.0 + (wordCount - 1) * 0.4;
    if (cadenceMode === "natural") {
      if (SENTENCE_END_RE.test(lastWord.trailingPunct)) {
        weight = Math.max(weight, config.sentenceHold + (wordCount - 1) * 0.25);
      } else if (CLAUSE_END_RE.test(lastWord.trailingPunct)) {
        weight = Math.max(weight, config.clauseHold + (wordCount - 1) * 0.25);
      }
    } else {
      weight = wordCount;
    }

    out.push({ kind: "word", word: mergedWord, weight });
    i = endIdx + 1;
  }

  return out;
}

export function tokenizeScript(
  rawText: string,
  cadenceMode: CadenceMode,
  cadenceConfig: CadenceConfig = DEFAULT_CADENCE_CONFIG,
  unitMode: UnitMode = "word",
): readonly TokenCue[] {
  const cues: TokenCue[] = [];
  const paragraphs = rawText.split(/\r?\n\s*\r?\n/);

  let doubleQuoteOpen = false;
  let singleQuoteOpen = false;
  let parenDepth = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const paragraph = paragraphs[pIdx] ?? "";
    const lines = paragraph.split(/\r?\n/);
    let paragraphHasContent = false;

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const rawLine = (lines[lIdx] ?? "").trim();
      if (rawLine.length === 0) {
        continue;
      }

      // Markdown heading (`# Title`, `## Subtitle`, `### Section`)
      const headingMatch = rawLine.match(MD_HEADING_RE);
      if (headingMatch) {
        const level = Math.min(3, headingMatch[1]!.length) as 1 | 2 | 3;
        const headingText = stripMarkdownToPlainText(headingMatch[2]!).trim();
        if (headingText.length > 0) {
          paragraphHasContent = true;
          const baseWeight = level === 1 ? 2.4 : level === 2 ? 2.0 : 1.75;
          cues.push({
            kind: "heading",
            level,
            text: headingText,
            weight: cadenceMode === "natural" ? baseWeight : 1.5,
          });
          const headingPause = cadenceMode === "natural" ? cadenceConfig.sentenceGap : 1.0;
          if (headingPause > 0) {
            cues.push({
              kind: "pause",
              reason: "sentence",
              weight: headingPause,
              inQuote: false,
            });
          }
          continue;
        }
      }

      // Markdown blockquote (`> line`) or list item (`- item`, `1. item`)
      let lineContent = rawLine;
      let lineBlockquoted = false;
      const quoteLineMatch = lineContent.match(MD_BLOCKQUOTE_RE);
      if (quoteLineMatch) {
        lineBlockquoted = true;
        lineContent = quoteLineMatch[1]!.trim();
      }
      lineContent = lineContent.replace(MD_LIST_PREFIX_RE, "");

      const styledTokens = tokenizeStyledLine(lineContent);

      for (const styled of styledTokens) {
        paragraphHasContent = true;
        const token = styled.text;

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
        const tokenInQuote =
          lineBlockquoted || inQuoteBefore || hadOpeningDouble || hadOpeningSingle;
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
          emphasis: styled.emphasis,
        };

        cues.push({
          kind: "word",
          word,
          weight:
            cadenceMode === "natural"
              ? computeWordWeight(parts.core, parts.trailingPunct, styled.emphasis, cadenceConfig)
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

        const quoteForPause = lineBlockquoted || doubleQuoteOpen || singleQuoteOpen;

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

      if (styledTokens.length > 0 && lIdx < lines.length - 1) {
        const last = cues[cues.length - 1];
        const lineGapWeight = cadenceMode === "natural" ? cadenceConfig.clauseGap : 1.0;
        if (last && last.kind !== "pause" && lineGapWeight > 0) {
          cues.push({
            kind: "pause",
            reason: "clause",
            weight: lineGapWeight,
            inQuote: lineBlockquoted || doubleQuoteOpen || singleQuoteOpen,
          });
        }
      }
    }

    if (paragraphHasContent && pIdx < paragraphs.length - 1) {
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

  return unitMode === "phrase"
    ? applyPhraseChunking(cues, cadenceMode, cadenceConfig)
    : cues;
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
      total += cue.word.text.split(/\s+/).filter(Boolean).length;
    } else if (cue.kind === "heading") {
      total += cue.text.split(/\s+/).filter(Boolean).length;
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
