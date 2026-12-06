import { SETTLED_POSE, type CuePose } from "../domain/motion.ts";
import {
  resolveCanvasTheme,
  resolveFontFamily,
  type CanvasSize,
  type RenderSettings,
  type TokenCue,
  type WordMeta,
} from "../domain/types.ts";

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
}

function buildFontString(
  italic: boolean,
  fontSize: number,
  fontFamily: string,
): string {
  return `${italic ? "italic " : ""}${fontSize}px ${fontFamily}`;
}

function fitWordLayout(
  ctx: CanvasRenderingContext2D,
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
  const italic = settings.editorialStyling && word.inParenthetical;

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
  let fontString = buildFontString(italic, fontSize, fontFamily);

  while (fontSize > minSize) {
    fontString = buildFontString(italic, fontSize, fontFamily);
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

  fontString = buildFontString(italic, fontSize, fontFamily);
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
  };
}

function drawQuoteBar(
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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

  if (settings.editorialStyling && cue && cue.kind === "word" && cue.word.inQuote) {
    drawQuoteBar(ctx, size, theme.accent, pose.quoteBarScaleY);
  } else if (settings.editorialStyling && cue && cue.kind === "pause" && cue.inQuote) {
    drawQuoteBar(ctx, size, theme.accent, pose.quoteBarScaleY);
  }

  if (settings.progressBar) {
    drawProgressBar(ctx, size, theme.accent, progressRatio);
  }

  if (!cue || cue.kind === "pause") {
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

  const centerY = size.height / 2 + layout.fontSize * pose.translateYRatio;
  ctx.translate(layout.focalCenterX, centerY);
  ctx.scale(pose.scale, pose.scale);
  ctx.translate(-layout.focalCenterX, -centerY);

  const wordAlpha =
    pose.opacity * (settings.editorialStyling && cue.word.inParenthetical ? 0.82 : 1);
  const punctAlpha = 0.52 * wordAlpha * pose.punctOpacityFactor;
  const punctShift = layout.fontSize * pose.punctOffsetRatio;

  let cursorX = layout.xStart;

  if (layout.leadingPunct.length > 0) {
    ctx.fillStyle = theme.foreground;
    ctx.globalAlpha = punctAlpha;
    ctx.fillText(layout.leadingPunct, cursorX - punctShift, centerY);
    cursorX += ctx.measureText(layout.leadingPunct).width;
  }

  if (layout.coreBefore.length > 0) {
    ctx.fillStyle = theme.foreground;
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
    ctx.fillStyle = theme.foreground;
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
