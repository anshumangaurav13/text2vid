import {
  interpolateAnchors,
  resolveActiveLanePosition,
  type AnchorPoint,
  type StreamParagraph,
  type StreamTimeline,
  type StreamTokenTiming,
} from "../domain/streamTimeline.ts";
import {
  resolveCanvasTheme,
  resolveFontFamily,
  type CanvasSize,
  type RenderSettings,
} from "../domain/types.ts";
import type { RenderContext2D } from "./frameRenderer.ts";

interface MeasuredStreamToken {
  readonly timing: StreamTokenTiming;
  readonly text: string;
  readonly fontString: string;
  readonly width: number;
  readonly isBold: boolean;
  readonly isHeading: boolean;
}

function getTokenText(timing: StreamTokenTiming): string {
  return timing.cue.kind === "heading" ? timing.cue.text : timing.cue.word.text;
}

function gapAfterToken(text: string, spaceW: number): number {
  if (
    (text.endsWith("-") && !text.endsWith("--")) ||
    text.endsWith("—") ||
    text.endsWith("–") ||
    text.endsWith("/")
  ) {
    return 0;
  }
  return spaceW;
}

function getTokenFont(
  timing: StreamTokenTiming,
  baseFontSize: number,
  fontFamily: string,
  editorialStyling: boolean,
): { fontString: string; isBold: boolean; isHeading: boolean } {
  if (timing.cue.kind === "heading") {
    const headingSize = Math.round(
      baseFontSize * (timing.cue.level === 1 ? 1.24 : timing.cue.level === 2 ? 1.12 : 1.04),
    );
    return {
      fontString: `700 ${headingSize}px ${fontFamily}`,
      isBold: true,
      isHeading: true,
    };
  }

  const word = timing.cue.word;
  const isBold = word.emphasis === "bold" || word.emphasis === "bold-italic";
  const isItalic =
    word.emphasis === "italic" ||
    word.emphasis === "bold-italic" ||
    (editorialStyling && word.inParenthetical);

  const parts: string[] = [];
  if (isItalic) {
    parts.push("italic");
  }
  if (isBold) {
    parts.push("700");
  }
  parts.push(`${baseFontSize}px`, fontFamily);
  return { fontString: parts.join(" "), isBold, isHeading: false };
}

function measureParagraphTokens(
  ctx: RenderContext2D,
  para: StreamParagraph,
  baseFontSize: number,
  fontFamily: string,
  editorialStyling: boolean,
): MeasuredStreamToken[] {
  const out: MeasuredStreamToken[] = [];
  for (const timing of para.tokens) {
    const text = getTokenText(timing);
    const { fontString, isBold, isHeading } = getTokenFont(
      timing,
      baseFontSize,
      fontFamily,
      editorialStyling,
    );
    ctx.font = fontString;
    out.push({
      timing,
      text,
      fontString,
      width: ctx.measureText(text).width,
      isBold,
      isHeading,
    });
  }
  return out;
}

function drawStreamToken(
  ctx: RenderContext2D,
  tok: MeasuredStreamToken,
  x: number,
  y: number,
  isActive: boolean,
  baseAlpha: number,
  foreground: string,
  accent: string,
  orpEnabled: boolean,
): void {
  ctx.font = tok.fontString;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const activeBoost = isActive ? 1.0 : 0.58;
  const alpha = baseAlpha * activeBoost;

  if (tok.isHeading || (tok.isBold && !orpEnabled)) {
    ctx.fillStyle = tok.isHeading ? foreground : accent;
    ctx.globalAlpha = isActive ? baseAlpha : alpha;
    ctx.fillText(tok.text, x, y);
    return;
  }

  if (orpEnabled && isActive && tok.timing.cue.kind === "word") {
    const word = tok.timing.cue.word;
    const safeOrp = Math.min(Math.max(0, word.orpIndex), Math.max(0, tok.text.length - 1));
    const before = tok.text.slice(0, safeOrp);
    const focal = tok.text.slice(safeOrp, safeOrp + 1);
    const after = tok.text.slice(safeOrp + 1);
    let cursorX = x;

    ctx.globalAlpha = baseAlpha;
    if (before.length > 0) {
      ctx.fillStyle = foreground;
      ctx.fillText(before, cursorX, y);
      cursorX += ctx.measureText(before).width;
    }
    if (focal.length > 0) {
      ctx.fillStyle = accent;
      ctx.fillText(focal, cursorX, y);
      cursorX += ctx.measureText(focal).width;
    }
    if (after.length > 0) {
      ctx.fillStyle = foreground;
      ctx.fillText(after, cursorX, y);
    }
    return;
  }

  ctx.fillStyle = foreground;
  ctx.globalAlpha = alpha;
  ctx.fillText(tok.text, x, y);
}

function drawProgressHairline(
  ctx: RenderContext2D,
  size: CanvasSize,
  accent: string,
  ratio: number,
): void {
  const clamped = Math.min(1, Math.max(0, ratio));
  if (clamped <= 0) {
    return;
  }
  const barHeight = Math.max(2, Math.round(size.height * 0.015));
  ctx.save();
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(0, size.height - barHeight, size.width * clamped, barHeight);
  ctx.restore();
}

function renderHorizontalStream(
  ctx: RenderContext2D,
  timeline: StreamTimeline,
  globalTimeMs: number,
  lanePos: number,
  size: CanvasSize,
  settings: RenderSettings,
  fontFamily: string,
  foreground: string,
  accent: string,
): void {
  const baseFontSize = Math.max(
    20,
    Math.min(72, Math.round(Math.min(size.height * 0.28, size.width * 0.08))),
  );
  ctx.font = `${baseFontSize}px ${fontFamily}`;
  const spaceW = Math.max(8, ctx.measureText(" ").width * 1.1);
  const laneHeight = Math.max(Math.round(baseFontSize * 1.9), Math.round(size.height * 0.6));

  for (const para of timeline.paragraphs) {
    const laneDelta = para.index - lanePos;
    if (Math.abs(laneDelta) > 1.35) {
      continue;
    }

    const measured = measureParagraphTokens(
      ctx,
      para,
      baseFontSize,
      fontFamily,
      settings.editorialStyling,
    );
    if (measured.length === 0) {
      continue;
    }

    const positions: { tok: MeasuredStreamToken; x: number; centerX: number }[] = [];
    let xCursor = 0;
    for (const tok of measured) {
      positions.push({ tok, x: xCursor, centerX: xCursor + tok.width / 2 });
      xCursor += tok.width + gapAfterToken(tok.text, spaceW);
    }

    const firstCenter = positions[0]!.centerX;
    const lastCenter = positions[positions.length - 1]!.centerX;
    const anchors: AnchorPoint[] = [
      { timeMs: para.startMs, value: firstCenter - size.width * 0.45 },
      ...positions.map((p) => ({ timeMs: p.tok.timing.midMs, value: p.centerX })),
      { timeMs: para.endMs, value: lastCenter + size.width * 0.45 },
    ];

    const cameraX = interpolateAnchors(anchors, globalTimeMs);
    const screenY = size.height / 2 + laneDelta * laneHeight;
    const laneAlpha = Math.max(0, 1 - Math.abs(laneDelta) * 0.72);

    if (para.inQuote && settings.editorialStyling && laneAlpha > 0.05) {
      ctx.save();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.45 * laneAlpha;
      const barW = Math.max(2, Math.round(size.width / 240));
      const barH = Math.round(baseFontSize * 1.1);
      ctx.fillRect(Math.max(12, Math.round(size.width * 0.03)), screenY - barH / 2, barW, barH);
      ctx.restore();
    }

    for (const item of positions) {
      const screenX = size.width / 2 + (item.x - cameraX);
      if (screenX + item.tok.width < -24 || screenX > size.width + 24) {
        continue;
      }
      const isActive =
        globalTimeMs >= item.tok.timing.startMs && globalTimeMs <= item.tok.timing.endMs;
      drawStreamToken(
        ctx,
        item.tok,
        screenX,
        screenY,
        isActive,
        laneAlpha,
        foreground,
        accent,
        settings.orpEnabled,
      );
    }
  }
}

interface WrappedLine {
  readonly items: { tok: MeasuredStreamToken; offsetX: number }[];
  readonly width: number;
  readonly y: number;
  readonly midMs: number;
}

function renderVerticalStream(
  ctx: RenderContext2D,
  timeline: StreamTimeline,
  globalTimeMs: number,
  lanePos: number,
  size: CanvasSize,
  settings: RenderSettings,
  fontFamily: string,
  foreground: string,
  accent: string,
): void {
  const baseFontSize = Math.max(
    18,
    Math.min(54, Math.round(Math.min(size.height * 0.16, size.width * 0.062))),
  );
  const paddingX = Math.max(28, Math.round(size.width * 0.08));
  const maxWidth = Math.max(120, size.width - paddingX * 2);
  ctx.font = `${baseFontSize}px ${fontFamily}`;
  const spaceW = Math.max(6, ctx.measureText(" ").width);
  const lineHeight = Math.round(baseFontSize * 1.48);
  const columnWidth = Math.round(size.width * 0.92);

  for (const para of timeline.paragraphs) {
    const laneDelta = para.index - lanePos;
    if (Math.abs(laneDelta) > 1.35) {
      continue;
    }

    const measured = measureParagraphTokens(
      ctx,
      para,
      baseFontSize,
      fontFamily,
      settings.editorialStyling,
    );
    if (measured.length === 0) {
      continue;
    }

    const lines: WrappedLine[] = [];
    let currentLine: MeasuredStreamToken[] = [];
    let currentWidth = 0;

    const pushLine = () => {
      if (currentLine.length === 0) {
        return;
      }
      const items: { tok: MeasuredStreamToken; offsetX: number }[] = [];
      let cursor = 0;
      let lastGap = 0;
      for (const tok of currentLine) {
        items.push({ tok, offsetX: cursor });
        lastGap = gapAfterToken(tok.text, spaceW);
        cursor += tok.width + lastGap;
      }
      const totalW = Math.max(0, cursor - lastGap);
      const lineStart = currentLine[0]!.timing.startMs;
      const lineEnd = currentLine[currentLine.length - 1]!.timing.endMs;
      lines.push({
        items,
        width: totalW,
        y: lines.length * lineHeight,
        midMs: (lineStart + lineEnd) / 2,
      });
      currentLine = [];
      currentWidth = 0;
    };

    for (const tok of measured) {
      // Headings occupy their own centered display line.
      if (tok.isHeading) {
        pushLine();
        lines.push({
          items: [{ tok, offsetX: 0 }],
          width: tok.width,
          y: lines.length * lineHeight,
          midMs: tok.timing.midMs,
        });
        continue;
      }

      const prevTok = currentLine[currentLine.length - 1];
      const leadingGap = prevTok ? gapAfterToken(prevTok.text, spaceW) : 0;
      const addedWidth = leadingGap + tok.width;
      if (currentLine.length > 0 && currentWidth + addedWidth > maxWidth) {
        pushLine();
      }
      const prevAfterFlush = currentLine[currentLine.length - 1];
      const flushGap = prevAfterFlush ? gapAfterToken(prevAfterFlush.text, spaceW) : 0;
      currentLine.push(tok);
      currentWidth += flushGap + tok.width;
    }
    pushLine();

    if (lines.length === 0) {
      continue;
    }

    const firstY = lines[0]!.y;
    const lastY = lines[lines.length - 1]!.y;
    const anchors: AnchorPoint[] = [
      { timeMs: para.startMs, value: firstY - size.height * 0.34 },
      ...lines.map((line) => ({ timeMs: line.midMs, value: line.y })),
      { timeMs: para.endMs, value: lastY + size.height * 0.34 },
    ];

    const cameraY = interpolateAnchors(anchors, globalTimeMs);
    const columnCenterX = size.width / 2 + laneDelta * columnWidth;
    const laneAlpha = Math.max(0, 1 - Math.abs(laneDelta) * 0.72);

    if (para.inQuote && settings.editorialStyling && laneAlpha > 0.05) {
      ctx.save();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.45 * laneAlpha;
      const barW = Math.max(2, Math.round(size.width / 240));
      const barH = Math.round(size.height * 0.44);
      ctx.fillRect(
        columnCenterX - maxWidth / 2 - Math.max(10, barW * 4),
        (size.height - barH) / 2,
        barW,
        barH,
      );
      ctx.restore();
    }

    for (const line of lines) {
      const screenY = size.height / 2 + (line.y - cameraY);
      if (screenY < -lineHeight || screenY > size.height + lineHeight) {
        continue;
      }
      const distRatio = Math.abs(screenY - size.height / 2) / (size.height * 0.52);
      const verticalFade = Math.max(0.15, 1 - Math.max(0, distRatio - 0.35) * 1.15);
      const lineAlpha = laneAlpha * verticalFade;
      const lineStartX = columnCenterX - line.width / 2;

      for (const item of line.items) {
        const isActive =
          globalTimeMs >= item.tok.timing.startMs && globalTimeMs <= item.tok.timing.endMs;
        drawStreamToken(
          ctx,
          item.tok,
          lineStartX + item.offsetX,
          screenY,
          isActive,
          lineAlpha,
          foreground,
          accent,
          settings.orpEnabled,
        );
      }
    }
  }
}

export function renderStreamFrame(
  ctx: RenderContext2D,
  timeline: StreamTimeline,
  globalTimeMs: number,
  size: CanvasSize,
  settings: RenderSettings,
): void {
  const theme = resolveCanvasTheme(settings);
  const fontFamily = resolveFontFamily(settings);

  ctx.save();
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, size.width, size.height);

  if (settings.progressBar && timeline.totalDurationMs > 0) {
    drawProgressHairline(
      ctx,
      size,
      theme.accent,
      globalTimeMs / timeline.totalDurationMs,
    );
  }

  if (timeline.paragraphs.length > 0) {
    const lanePos = resolveActiveLanePosition(timeline, globalTimeMs);
    if (settings.motionMode === "stream-horizontal") {
      renderHorizontalStream(
        ctx,
        timeline,
        globalTimeMs,
        lanePos,
        size,
        settings,
        fontFamily,
        theme.foreground,
        theme.accent,
      );
    } else {
      renderVerticalStream(
        ctx,
        timeline,
        globalTimeMs,
        lanePos,
        size,
        settings,
        fontFamily,
        theme.foreground,
        theme.accent,
      );
    }
  }

  ctx.restore();
}
