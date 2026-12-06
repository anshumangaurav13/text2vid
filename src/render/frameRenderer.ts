import {
  resolveCanvasTheme,
  resolveFontFamily,
  type CanvasSize,
  type RenderSettings,
  type TokenCue,
} from "../domain/types.ts";

interface FittedWordLayout {
  readonly fontSize: number;
  readonly fontString: string;
  readonly xStart: number;
  readonly focalCenterX: number;
  readonly before: string;
  readonly focal: string;
  readonly after: string;
}

function fitWordLayout(
  ctx: CanvasRenderingContext2D,
  text: string,
  orpIndex: number,
  orpEnabled: boolean,
  size: CanvasSize,
  fontFamily: string,
): FittedWordLayout {
  const paddingX = Math.max(24, Math.round(size.width * 0.06));
  const maxWidth = Math.max(40, size.width - paddingX * 2);
  const initialSize = Math.max(24, Math.min(144, Math.round(Math.min(size.height * 0.42, size.width * 0.14))));
  const minSize = 14;

  const safeOrp = Math.min(Math.max(0, orpIndex), Math.max(0, text.length - 1));
  const before = orpEnabled ? text.slice(0, safeOrp) : text;
  const focal = orpEnabled ? text.slice(safeOrp, safeOrp + 1) : "";
  const after = orpEnabled ? text.slice(safeOrp + 1) : "";

  let fontSize = initialSize;
  let fontString = `${fontSize}px ${fontFamily}`;

  while (fontSize > minSize) {
    fontString = `${fontSize}px ${fontFamily}`;
    ctx.font = fontString;

    if (!orpEnabled) {
      if (ctx.measureText(text).width <= maxWidth) {
        break;
      }
    } else {
      const beforeW = ctx.measureText(before).width;
      const focalW = ctx.measureText(focal).width;
      const afterW = ctx.measureText(after).width;
      const totalW = beforeW + focalW + afterW;
      if (totalW <= maxWidth) {
        break;
      }
    }
    fontSize -= 2;
  }

  fontString = `${fontSize}px ${fontFamily}`;
  ctx.font = fontString;

  if (!orpEnabled) {
    const totalW = ctx.measureText(text).width;
    return {
      fontSize,
      fontString,
      xStart: (size.width - totalW) / 2,
      focalCenterX: size.width / 2,
      before,
      focal,
      after,
    };
  }

  const beforeW = ctx.measureText(before).width;
  const focalW = ctx.measureText(focal).width;
  const afterW = ctx.measureText(after).width;
  const totalW = beforeW + focalW + afterW;

  // Anchor focal glyph at horizontal center when margins allow; otherwise shift minimally to stay inside padding.
  const desiredStart = size.width / 2 - beforeW - focalW / 2;
  const minStart = paddingX;
  const maxStart = Math.max(paddingX, size.width - paddingX - totalW);
  const xStart = Math.min(maxStart, Math.max(minStart, desiredStart));
  const focalCenterX = xStart + beforeW + focalW / 2;

  return {
    fontSize,
    fontString,
    xStart,
    focalCenterX,
    before,
    focal,
    after,
  };
}

export function renderCueFrame(
  ctx: CanvasRenderingContext2D,
  cue: TokenCue | null,
  size: CanvasSize,
  settings: RenderSettings,
): void {
  const theme = resolveCanvasTheme(settings);
  const fontFamily = resolveFontFamily(settings);

  ctx.save();
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, size.width, size.height);

  if (!cue || cue.kind === "pause") {
    ctx.restore();
    return;
  }

  const layout = fitWordLayout(
    ctx,
    cue.text,
    cue.orpIndex,
    settings.orpEnabled,
    size,
    fontFamily,
  );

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
  const centerY = size.height / 2;

  if (!settings.orpEnabled) {
    ctx.fillStyle = theme.foreground;
    ctx.fillText(layout.before, layout.xStart, centerY);
    ctx.restore();
    return;
  }

  let cursorX = layout.xStart;
  if (layout.before.length > 0) {
    ctx.fillStyle = theme.foreground;
    ctx.fillText(layout.before, cursorX, centerY);
    cursorX += ctx.measureText(layout.before).width;
  }

  if (layout.focal.length > 0) {
    ctx.fillStyle = theme.accent;
    ctx.fillText(layout.focal, cursorX, centerY);
    cursorX += ctx.measureText(layout.focal).width;
  }

  if (layout.after.length > 0) {
    ctx.fillStyle = theme.foreground;
    ctx.fillText(layout.after, cursorX, centerY);
  }

  ctx.restore();
}
