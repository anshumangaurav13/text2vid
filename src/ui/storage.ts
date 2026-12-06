import {
  BUILTIN_FONTS,
  DEFAULT_CADENCE_CONFIG,
  MOTION_PRESETS,
  SIZE_PRESETS,
  THEME_PRESETS,
  type CadenceConfig,
  type CadenceMode,
  type CanvasTheme,
  type FontId,
  type MotionMode,
  type RenderSettings,
  type SizePresetId,
  type ThemePresetId,
  type UnitMode,
} from "../domain/types.ts";

const STORAGE_KEY = "text2vid:settings:v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function parseCadenceConfig(raw: unknown): CadenceConfig | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  return {
    longWordBoost: isFiniteInRange(raw.longWordBoost, 0, 0.8)
      ? raw.longWordBoost
      : DEFAULT_CADENCE_CONFIG.longWordBoost,
    clauseHold: isFiniteInRange(raw.clauseHold, 1, 2.5)
      ? raw.clauseHold
      : DEFAULT_CADENCE_CONFIG.clauseHold,
    clauseGap: isFiniteInRange(raw.clauseGap, 0, 1.5)
      ? raw.clauseGap
      : DEFAULT_CADENCE_CONFIG.clauseGap,
    sentenceHold: isFiniteInRange(raw.sentenceHold, 1, 2.5)
      ? raw.sentenceHold
      : DEFAULT_CADENCE_CONFIG.sentenceHold,
    sentenceGap: isFiniteInRange(raw.sentenceGap, 0, 2.5)
      ? raw.sentenceGap
      : DEFAULT_CADENCE_CONFIG.sentenceGap,
    paragraphGap: isFiniteInRange(raw.paragraphGap, 0, 3.5)
      ? raw.paragraphGap
      : DEFAULT_CADENCE_CONFIG.paragraphGap,
  };
}

function parseCustomColors(raw: unknown): CanvasTheme | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  if (!isHexColor(raw.background) || !isHexColor(raw.foreground) || !isHexColor(raw.accent)) {
    return undefined;
  }
  return {
    background: raw.background,
    foreground: raw.foreground,
    accent: raw.accent,
  };
}

export function loadStoredSettings(): Partial<RenderSettings> | undefined {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return undefined;
    }

    const validSizes = new Set<SizePresetId>(SIZE_PRESETS.map((s) => s.id));
    const validThemes = new Set<ThemePresetId>([
      ...THEME_PRESETS.map((t) => t.id),
      "custom",
    ]);
    const validFonts = new Set<FontId>(BUILTIN_FONTS.map((f) => f.id));

    const out: {
      wpm?: number;
      cadenceMode?: CadenceMode;
      cadenceConfig?: CadenceConfig;
      unitMode?: UnitMode;
      motionMode?: MotionMode;
      sizePreset?: SizePresetId;
      themePreset?: ThemePresetId;
      customColors?: CanvasTheme;
      fontId?: FontId;
      orpEnabled?: boolean;
      editorialStyling?: boolean;
      progressBar?: boolean;
    } = {};

    if (isFiniteInRange(parsed.wpm, 60, 900)) {
      out.wpm = parsed.wpm;
    }
    if (parsed.cadenceMode === "natural" || parsed.cadenceMode === "uniform") {
      out.cadenceMode = parsed.cadenceMode;
    }
    const cadenceConfig = parseCadenceConfig(parsed.cadenceConfig);
    if (cadenceConfig) {
      out.cadenceConfig = cadenceConfig;
    }
    if (parsed.unitMode === "word" || parsed.unitMode === "phrase") {
      out.unitMode = parsed.unitMode;
    }
    const validMotions = new Set<MotionMode>(MOTION_PRESETS.map((m) => m.id));
    if (parsed.motionMode === "kinetic") {
      out.motionMode = "rise";
    } else if (
      typeof parsed.motionMode === "string" &&
      validMotions.has(parsed.motionMode as MotionMode)
    ) {
      out.motionMode = parsed.motionMode as MotionMode;
    }
    if (typeof parsed.sizePreset === "string" && validSizes.has(parsed.sizePreset as SizePresetId)) {
      out.sizePreset = parsed.sizePreset as SizePresetId;
    }
    if (
      typeof parsed.themePreset === "string" &&
      validThemes.has(parsed.themePreset as ThemePresetId)
    ) {
      out.themePreset = parsed.themePreset as ThemePresetId;
    }
    const customColors = parseCustomColors(parsed.customColors);
    if (customColors) {
      out.customColors = customColors;
    }
    if (typeof parsed.fontId === "string" && validFonts.has(parsed.fontId as FontId)) {
      out.fontId = parsed.fontId as FontId;
    }
    if (typeof parsed.orpEnabled === "boolean") {
      out.orpEnabled = parsed.orpEnabled;
    }
    if (typeof parsed.editorialStyling === "boolean") {
      out.editorialStyling = parsed.editorialStyling;
    }
    if (typeof parsed.progressBar === "boolean") {
      out.progressBar = parsed.progressBar;
    }

    return out;
  } catch {
    return undefined;
  }
}

export function saveStoredSettings(settings: RenderSettings): void {
  try {
    const serializable = {
      wpm: settings.wpm,
      cadenceMode: settings.cadenceMode,
      cadenceConfig: settings.cadenceConfig,
      unitMode: settings.unitMode,
      motionMode: settings.motionMode,
      sizePreset: settings.sizePreset,
      themePreset: settings.themePreset,
      customColors: settings.customColors,
      fontId: settings.fontId === "custom" ? "serif" : settings.fontId,
      orpEnabled: settings.orpEnabled,
      editorialStyling: settings.editorialStyling,
      progressBar: settings.progressBar,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}
