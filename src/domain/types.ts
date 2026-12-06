export type SizePresetId = "classic" | "wide" | "square" | "vertical" | "card";
export type ThemePresetId = "gallery" | "ink" | "paper" | "custom";
export type FontId = "sample" | "sans" | "serif" | "mono" | "custom";
export type ExportFormat = "gif" | "mp4";
export type CadenceMode = "natural" | "uniform";
export type MotionMode =
  | "rise"
  | "glide-left"
  | "flow-up"
  | "pop"
  | "arc"
  | "stream-horizontal"
  | "stream-vertical"
  | "instant";

export interface MotionPresetOption {
  readonly id: MotionMode;
  readonly label: string;
}

export const MOTION_PRESETS: readonly MotionPresetOption[] = [
  { id: "rise", label: "Settle up" },
  { id: "glide-left", label: "Right → Left" },
  { id: "flow-up", label: "Bottom → Top" },
  { id: "stream-horizontal", label: "Stream R → L" },
  { id: "stream-vertical", label: "Stream B → T" },
  { id: "pop", label: "Elastic pop" },
  { id: "arc", label: "Arc swing" },
  { id: "instant", label: "Instant" },
];

export function isContinuousStreamMotion(mode: MotionMode): boolean {
  return mode === "stream-horizontal" || mode === "stream-vertical";
}
export type UnitMode = "word" | "phrase";
export type TextEmphasis = "none" | "italic" | "bold" | "bold-italic";
export type PauseReason = "clause" | "sentence" | "paragraph";

export interface CadenceConfig {
  readonly longWordBoost: number;
  readonly clauseHold: number;
  readonly clauseGap: number;
  readonly sentenceHold: number;
  readonly sentenceGap: number;
  readonly paragraphGap: number;
}

export const DEFAULT_CADENCE_CONFIG: CadenceConfig = {
  longWordBoost: 0.25,
  clauseHold: 1.45,
  clauseGap: 0.4,
  sentenceHold: 1.55,
  sentenceGap: 0.75,
  paragraphGap: 1.6,
};

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface SizePreset {
  readonly id: SizePresetId;
  readonly label: string;
  readonly size: CanvasSize;
}

export interface CanvasTheme {
  readonly background: string;
  readonly foreground: string;
  readonly accent: string;
}

export interface ThemePreset {
  readonly id: Exclude<ThemePresetId, "custom">;
  readonly label: string;
  readonly theme: CanvasTheme;
}

export interface FontOption {
  readonly id: FontId;
  readonly label: string;
  readonly family: string;
}

export interface WordMeta {
  readonly text: string;
  readonly leadingPunct: string;
  readonly core: string;
  readonly trailingPunct: string;
  readonly orpIndex: number;
  readonly inQuote: boolean;
  readonly inParenthetical: boolean;
  readonly emphasis: TextEmphasis;
}

export type TokenCue =
  | {
      readonly kind: "word";
      readonly word: WordMeta;
      readonly weight: number;
    }
  | {
      readonly kind: "heading";
      readonly level: 1 | 2 | 3;
      readonly text: string;
      readonly weight: number;
    }
  | {
      readonly kind: "pause";
      readonly reason: PauseReason;
      readonly weight: number;
      readonly inQuote: boolean;
    };

export interface RenderSettings {
  readonly wpm: number;
  readonly cadenceMode: CadenceMode;
  readonly cadenceConfig: CadenceConfig;
  readonly unitMode: UnitMode;
  readonly motionMode: MotionMode;
  readonly sizePreset: SizePresetId;
  readonly themePreset: ThemePresetId;
  readonly customColors: CanvasTheme;
  readonly fontId: FontId;
  readonly customFontFamily: string | null;
  readonly customFontLabel: string | null;
  readonly orpEnabled: boolean;
  readonly editorialStyling: boolean;
  readonly progressBar: boolean;
}

export type PlaybackState =
  | { readonly kind: "idle" }
  | { readonly kind: "playing" }
  | { readonly kind: "paused" };

export type ExportState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "encoding";
      readonly format: ExportFormat;
      readonly completedCues: number;
      readonly totalCues: number;
    }
  | {
      readonly kind: "done";
      readonly format: ExportFormat;
      readonly blobUrl: string;
      readonly filename: string;
      readonly bytes: number;
    }
  | {
      readonly kind: "error";
      readonly format: ExportFormat;
      readonly message: string;
    };

export const SIZE_PRESETS: readonly SizePreset[] = [
  { id: "classic", label: "Strip 4:1 · 800 × 200", size: { width: 800, height: 200 } },
  { id: "wide", label: "Landscape 16:9 · 1280 × 720", size: { width: 1280, height: 720 } },
  { id: "square", label: "Square 1:1 · 1080 × 1080", size: { width: 1080, height: 1080 } },
  { id: "vertical", label: "Portrait 9:16 · 720 × 1280", size: { width: 720, height: 1280 } },
  { id: "card", label: "Editorial 4:3 · 960 × 720", size: { width: 960, height: 720 } },
];

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: "gallery",
    label: "Gallery",
    theme: { background: "#FFFFFF", foreground: "#111111", accent: "#DC2626" },
  },
  {
    id: "ink",
    label: "Ink",
    theme: { background: "#0F0F10", foreground: "#F5F5F4", accent: "#F97316" },
  },
  {
    id: "paper",
    label: "Paper",
    theme: { background: "#F4EFE6", foreground: "#1C1917", accent: "#B91C1C" },
  },
];

export const BUILTIN_FONTS: readonly FontOption[] = [
  { id: "sample", label: "Original", family: '"Text2VidSample", sans-serif' },
  { id: "sans", label: "Inter", family: '"Inter", system-ui, sans-serif' },
  { id: "serif", label: "Georgia", family: 'Georgia, "Times New Roman", serif' },
  { id: "mono", label: "Mono", family: '"JetBrains Mono", ui-monospace, monospace' },
];

export function resolveCanvasSize(presetId: SizePresetId): CanvasSize {
  const found = SIZE_PRESETS.find((preset) => preset.id === presetId);
  return found ? found.size : SIZE_PRESETS[0]!.size;
}

export function resolveCanvasTheme(settings: RenderSettings): CanvasTheme {
  if (settings.themePreset === "custom") {
    return settings.customColors;
  }
  const found = THEME_PRESETS.find((preset) => preset.id === settings.themePreset);
  return found ? found.theme : THEME_PRESETS[0]!.theme;
}

export function resolveFontFamily(settings: RenderSettings): string {
  if (settings.fontId === "custom" && settings.customFontFamily) {
    return settings.customFontFamily;
  }
  const found = BUILTIN_FONTS.find((font) => font.id === settings.fontId);
  return found ? found.family : BUILTIN_FONTS[0]!.family;
}

export function isCueInQuote(cue: TokenCue | null): boolean {
  if (!cue) {
    return false;
  }
  if (cue.kind === "word") {
    return cue.word.inQuote;
  }
  if (cue.kind === "pause") {
    return cue.inQuote;
  }
  return false;
}
