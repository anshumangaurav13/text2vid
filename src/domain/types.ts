export type SizePresetId = "classic" | "square" | "wide" | "vertical";
export type ThemePresetId = "gallery" | "ink" | "paper" | "custom";
export type FontId = "sample" | "sans" | "serif" | "mono" | "custom";
export type ExportFormat = "gif" | "mp4";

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

export type TokenCue =
  | {
      readonly kind: "word";
      readonly text: string;
      readonly orpIndex: number;
      readonly frames: number;
    }
  | {
      readonly kind: "pause";
      readonly frames: number;
    };

export interface RenderSettings {
  readonly fps: number;
  readonly sizePreset: SizePresetId;
  readonly themePreset: ThemePresetId;
  readonly customColors: CanvasTheme;
  readonly fontId: FontId;
  readonly customFontFamily: string | null;
  readonly customFontLabel: string | null;
  readonly orpEnabled: boolean;
  readonly punctuationPauses: boolean;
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
      readonly completedFrames: number;
      readonly totalFrames: number;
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
  { id: "classic", label: "600 × 150", size: { width: 600, height: 150 } },
  { id: "wide", label: "1280 × 720", size: { width: 1280, height: 720 } },
  { id: "square", label: "1080 × 1080", size: { width: 1080, height: 1080 } },
  { id: "vertical", label: "720 × 1280", size: { width: 720, height: 1280 } },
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
