import { SETTLED_POSE, type CuePose } from "../domain/motion.ts";
import {
  isCueInQuote,
  resolveCanvasTheme,
  resolveFontFamily,
  type CanvasSize,
  type RenderSettings,
  type TokenCue,
  type WordMeta,
} from "../domain/types.ts";

export type RenderContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface FittedWordLayout {
  readonly fontSize: number;
  readonly fontString: string;
  readonly xStart: number;
  readonly focalCenterX: number;
  readonly leadingPunct: string;
  readonly coreBefore: string;
  readonly focal: string;
  readonly coreAfter: string;
  readonly trailingPunct: string;
  readonly isBold: boolean;
}

function buildFontString(
  bold: boolean,
  italic: boolean,
  fontSize: number,
  fontFamily: string,
): string {
  const parts: string[] = [];
  if (italic) {
    parts.push("italic");
  }
  if (bold) {
    parts.push("700");
  }
  parts.push(`${fontSize}px`, fontFamily);
  return parts.join(" ");
}

function fitWordLayout(
  ctx: RenderContext2D,
  word: WordMeta,
  settings: RenderSettings,
  size: CanvasSize,
  fontFamily: string,
): FittedWordLayout {
  const paddingX = Math.max(28, Math.round(size.width * 0.07));
  const maxWidth = Math.max(40, size.width - paddingX * 2);
  const initialSize = Math.max(
    24,
    Math.min(144, Math.round(Math.min(size.height * 0.42, size.width * 0.14))),
  );
  const minSize = 14;

  const isBold = word.emphasis === "bold" || word.emphasis === "bold-italic";
  const isItalic =
    word.emphasis === "italic" ||
    word.emphasis === "bold-italic" ||
    (settings.editorialStyling && word.inParenthetical);

  const safeOrp = Math.min(Math.max(0, word.orpIndex), Math.max(0, word.text.length - 1));
  const coreOrp = Math.min(
    Math.max(0, safeOrp - word.leadingPunct.length),
    Math.max(0, word.core.length - 1),
  );

  const leadingPunct = settings.editorialStyling ? word.leadingPunct : "";
  const trailingPunct = settings.editorialStyling ? word.trailingPunct : "";
  const bodyText = settings.editorialStyling ? word.core : word.text;
  const splitIndex = settings.editorialStyling ? coreOrp : safeOrp;

  const coreBefore = settings.orpEnabled ? bodyText.slice(0, splitIndex) : bodyText;
  const focal = settings.orpEnabled ? bodyText.slice(splitIndex, splitIndex + 1) : "";
  const coreAfter = settings.orpEnabled ? bodyText.slice(splitIndex + 1) : "";

  let fontSize = initialSize;
  let fontString = buildFontString(isBold, isItalic, fontSize, fontFamily);

  while (fontSize > minSize) {
    fontString = buildFontString(isBold, isItalic, fontSize, fontFamily);
    ctx.font = fontString;

    const totalW =
      ctx.measureText(leadingPunct).width +
      ctx.measureText(coreBefore).width +
      ctx.measureText(focal).width +
      ctx.measureText(coreAfter).width +
      ctx.measureText(trailingPunct).width;

    if (totalW <= maxWidth) {
      break;
    }
    fontSize -= 2;
  }

  fontString = buildFontString(isBold, isItalic, fontSize, fontFamily);
  ctx.font = fontString;

  const leadW = ctx.measureText(leadingPunct).width;
  const beforeW = ctx.measureText(coreBefore).width;
  const focalW = ctx.measureText(focal).width;
  const afterW = ctx.measureText(coreAfter).width;
  const trailW = ctx.measureText(trailingPunct).width;
  const totalW = leadW + beforeW + focalW + afterW + trailW;

  if (!settings.orpEnabled) {
    return {
      fontSize,
      fontString,
      xStart: (size.width - totalW) / 2,
      focalCenterX: size.width / 2,
      leadingPunct,
      coreBefore,
      focal,
      coreAfter,
      trailingPunct,
      isBold,
    };
  }

  const desiredStart = size.width / 2 - (leadW + beforeW + focalW / 2);
  const minStart = paddingX;
  const maxStart = Math.max(paddingX, size.width - paddingX - totalW);
  const xStart = Math.min(maxStart, Math.max(minStart, desiredStart));
  const focalCenterX = xStart + leadW + beforeW + focalW / 2;

  return {
    fontSize,
    fontString,
    xStart,
    focalCenterX,
    leadingPunct,
    coreBefore,
    focal,
    coreAfter,
    trailingPunct,
    isBold,
  };
}

function wrapHeadingLines(
  ctx: RenderContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1 || ctx.measureText(text).width <= maxWidth) {
    return [text];
  }

  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i]!;
    }
  }
  lines.push(current);
  return lines;
}

function renderHeading(
  ctx: RenderContext2D,
  text: string,
  level: 1 | 2 | 3,
  size: CanvasSize,
  fontFamily: string,
  foreground: string,
  accent: string,
  pose: CuePose,
): void {
  const paddingX = Math.max(28, Math.round(size.width * 0.08));
  const maxWidth = Math.max(60, size.width - paddingX * 2);
  const scaleFactor = level === 1 ? 0.34 : level === 2 ? 0.28 : 0.24;
  let fontSize = Math.max(
    20,
    Math.min(96, Math.round(Math.min(size.height * scaleFactor, size.width * 0.11))),
  );
  const minSize = 14;
  let lines: string[] = [text];

  while (fontSize > minSize) {
    ctx.font = buildFontString(true, false, fontSize, fontFamily);
    lines = wrapHeadingLines(ctx, text, maxWidth);
    const totalHeight = lines.length * fontSize * 1.2;
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (lines.length <= 2 && totalHeight <= size.height * 0.72 && widest <= maxWidth) {
      break;
    }
    fontSize -= 2;
  }

  ctx.font = buildFontString(true, false, fontSize, fontFamily);
  lines = wrapHeadingLines(ctx, text, maxWidth);

  const lineHeight = fontSize * 1.22;
  const blockHeight = lines.length * lineHeight;
  const baseCenterX = size.width / 2 + size.width * pose.offsetXRatio;
  const baseCenterY = size.height / 2 + size.height * pose.offsetYRatio;

  ctx.translate(baseCenterX, baseCenterY);
  ctx.scale(pose.scaleX, pose.scaleY);
  ctx.translate(-baseCenterX, -baseCenterY);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = foreground;
  ctx.globalAlpha = pose.opacity;

  const startY = baseCenterY - blockHeight / 2 + lineHeight / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i]!, baseCenterX, startY + i * lineHeight);
  }

  // Accent underline beneath H1 or accent bar above H2/H3.
  const ruleWidth = Math.min(maxWidth * 0.5, Math.max(36, Math.round(size.width * 0.12)));
  const ruleHeight = Math.max(2, Math.round(size.height / 75));
  const ruleY =
    level === 1
      ? startY + (lines.length - 1) * lineHeight + fontSize * 0.72
      : startY - fontSize * 0.78;
  ctx.fillStyle = accent;
  ctx.globalAlpha = pose.opacity * 0.85;
  ctx.fillRect(baseCenterX - ruleWidth / 2, ruleY, ruleWidth, ruleHeight);
}

function drawQuoteBar(
  ctx: RenderContext2D,
  size: CanvasSize,
  accentColor: string,
  scaleY: number,
): void {
  if (scaleY <= 0.01) {
    return;
  }
  const barWidth = Math.max(2, Math.round(size.width / 220));
  const barX = Math.max(12, Math.round(size.width * 0.032));
  const fullHeight = Math.round(size.height * 0.48);
  const scaledHeight = fullHeight * Math.min(1, Math.max(0, scaleY));
  const barTop = Math.round((size.height - scaledHeight) / 2);

  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(barX, barTop, barWidth, scaledHeight);
  ctx.restore();
}

function drawProgressBar(
  ctx: RenderContext2D,
  size: CanvasSize,
  accentColor: string,
  progressRatio: number,
): void {
  const clamped = Math.min(1, Math.max(0, progressRatio));
  if (clamped <= 0) {
    return;
  }
  const barHeight = Math.max(2, Math.round(size.height * 0.015));
  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(0, size.height - barHeight, size.width * clamped, barHeight);
  ctx.restore();
}

export function renderCueFrame(
  ctx: RenderContext2D,
  cue: TokenCue | null,
  size: CanvasSize,
  settings: RenderSettings,
  progressRatio = 0,
  pose: CuePose = SETTLED_POSE,
): void {
  const theme = resolveCanvasTheme(settings);
  const fontFamily = resolveFontFamily(settings);

  ctx.save();
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, size.width, size.height);

  if (settings.editorialStyling && isCueInQuote(cue)) {
    drawQuoteBar(ctx, size, theme.accent, pose.quoteBarScaleY);
  }

  if (settings.progressBar) {
    drawProgressBar(ctx, size, theme.accent, progressRatio);
  }

  if (!cue || cue.kind === "pause") {
    ctx.restore();
    return;
  }

  if (cue.kind === "heading") {
    renderHeading(
      ctx,
      cue.text,
      cue.level,
      size,
      fontFamily,
      theme.foreground,
      theme.accent,
      pose,
    );
    ctx.restore();
    return;
  }

  const layout = fitWordLayout(ctx, cue.word, settings, size, fontFamily);

  if (settings.orpEnabled) {
    const tickLength = Math.max(6, Math.round(size.height * 0.06));
    const guideInset = Math.max(8, Math.round(size.height * 0.08));
    ctx.strokeStyle = theme.foreground;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = Math.max(1, Math.round(size.width / 450));
    ctx.beginPath();
    ctx.moveTo(layout.focalCenterX, guideInset);
    ctx.lineTo(layout.focalCenterX, guideInset + tickLength);
    ctx.moveTo(layout.focalCenterX, size.height - guideInset - tickLength);
    ctx.lineTo(layout.focalCenterX, size.height - guideInset);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.font = layout.fontString;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const offsetX = size.width * pose.offsetXRatio;
  const centerY = size.height / 2 + size.height * pose.offsetYRatio;
  const anchorX = layout.focalCenterX + offsetX;
  ctx.translate(anchorX, centerY);
  ctx.scale(pose.scaleX, pose.scaleY);
  ctx.translate(-layout.focalCenterX, -centerY);

  const wordAlpha =
    pose.opacity * (settings.editorialStyling && cue.word.inParenthetical ? 0.82 : 1);
  const punctAlpha = 0.52 * wordAlpha * pose.punctOpacityFactor;
  const punctShift = layout.fontSize * pose.punctOffsetRatio;
  const coreColor =
    layout.isBold && !settings.orpEnabled ? theme.accent : theme.foreground;

  let cursorX = layout.xStart;

  if (layout.leadingPunct.length > 0) {
    ctx.fillStyle = theme.foreground;
    ctx.globalAlpha = punctAlpha;
    ctx.fillText(layout.leadingPunct, cursorX - punctShift, centerY);
    cursorX += ctx.measureText(layout.leadingPunct).width;
  }

  if (layout.coreBefore.length > 0) {
    ctx.fillStyle = coreColor;
    ctx.globalAlpha = wordAlpha;
    ctx.fillText(layout.coreBefore, cursorX, centerY);
    cursorX += ctx.measureText(layout.coreBefore).width;
  }

  if (layout.focal.length > 0) {
    ctx.fillStyle = theme.accent;
    ctx.globalAlpha = pose.opacity;
    ctx.fillText(layout.focal, cursorX, centerY);
    cursorX += ctx.measureText(layout.focal).width;
  }

  if (layout.coreAfter.length > 0) {
    ctx.fillStyle = coreColor;
    ctx.globalAlpha = wordAlpha;
    ctx.fillText(layout.coreAfter, cursorX, centerY);
    cursorX += ctx.measureText(layout.coreAfter).width;
  }

  if (layout.trailingPunct.length > 0) {
    ctx.fillStyle = theme.foreground;
    ctx.globalAlpha = punctAlpha;
    ctx.fillText(layout.trailingPunct, cursorX + punctShift, centerY);
  }

  ctx.restore();
}
