import { tokenizeScript } from "./tokenizer.ts";
import {
  DEFAULT_CADENCE_CONFIG,
  type CadenceConfig,
  type ExportFormat,
  type ExportState,
  type PlaybackState,
  type RenderSettings,
  type TokenCue,
} from "./types.ts";

export const MIN_WPM = 60;
export const MAX_WPM = 900;

export interface SamplePreset {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export const SAMPLE_PRESETS: readonly SamplePreset[] = [
  {
    id: "editorial",
    label: "Prose & markdown",
    text:
      "# ISO Paper Sizes\n\n" +
      "A sheet of **A4 paper** measures 210 by 297 millimeters. Cut it in half along the longer side, " +
      "and you get two sheets of A5 with the exact same aspect ratio.\n\n" +
      "That ratio—the *square root of two* (about 1.414)—lets documents scale up or down without cropping. " +
      "The same rule runs from A0 down to A10...",
  },
  {
    id: "classic",
    label: "Plain text",
    text:
      "This is a sample text for testing playback and timing.\n" +
      "Replace it with your own script to preview the video.",
  },
  {
    id: "technical",
    label: "Technical brief",
    text:
      "## Rendering Notes\n\n" +
      "Video frames are encoded in the browser with `WebCodecs` and `OffscreenCanvas`. " +
      "No files leave the device during export.\n\n" +
      "Check **bold text**, terms like `input/output`, and long words such as `synchronization` " +
      "against the selected canvas size.",
  },
];

export const DEFAULT_SAMPLE_TEXT = SAMPLE_PRESETS[0]!.text;

export interface AppState {
  readonly script: string;
  readonly cues: readonly TokenCue[];
  readonly currentCueIndex: number;
  readonly playback: PlaybackState;
  readonly settings: RenderSettings;
  readonly exportState: ExportState;
}

export type AppEvent =
  | { readonly type: "SET_SCRIPT"; readonly script: string }
  | { readonly type: "UPDATE_SETTINGS"; readonly patch: Partial<RenderSettings> }
  | { readonly type: "UPDATE_CADENCE_CONFIG"; readonly patch: Partial<CadenceConfig> }
  | { readonly type: "RESET_CADENCE_CONFIG" }
  | { readonly type: "PLAY" }
  | { readonly type: "PAUSE" }
  | { readonly type: "TOGGLE_PLAY" }
  | { readonly type: "TICK" }
  | { readonly type: "SEEK"; readonly cueIndex: number }
  | { readonly type: "STEP"; readonly delta: number }
  | { readonly type: "EXPORT_START"; readonly format: ExportFormat; readonly totalCues: number }
  | { readonly type: "EXPORT_PROGRESS"; readonly completedCues: number }
  | {
      readonly type: "EXPORT_DONE";
      readonly format: ExportFormat;
      readonly blobUrl: string;
      readonly filename: string;
      readonly bytes: number;
    }
  | { readonly type: "EXPORT_ERROR"; readonly format: ExportFormat; readonly message: string }
  | { readonly type: "EXPORT_RESET" };

export function clampWpm(value: number): number {
  if (!Number.isFinite(value)) {
    return 240;
  }
  return Math.min(MAX_WPM, Math.max(MIN_WPM, Math.round(value / 10) * 10));
}

export function createInitialState(
  initialScript = DEFAULT_SAMPLE_TEXT,
  preferReducedMotion = false,
  settingsOverride?: Partial<RenderSettings>,
): AppState {
  const baseSettings: RenderSettings = {
    wpm: 240,
    cadenceMode: "natural",
    cadenceConfig: DEFAULT_CADENCE_CONFIG,
    unitMode: "word",
    motionMode: preferReducedMotion ? "instant" : "rise",
    sizePreset: "classic",
    themePreset: "ink",
    customColors: { background: "#FFFFFF", foreground: "#111111", accent: "#DC2626" },
    fontId: "serif",
    customFontFamily: null,
    customFontLabel: null,
    orpEnabled: false,
    editorialStyling: true,
    progressBar: true,
  };
  const settings: RenderSettings = settingsOverride
    ? {
        ...baseSettings,
        ...settingsOverride,
        wpm: settingsOverride.wpm !== undefined ? clampWpm(settingsOverride.wpm) : baseSettings.wpm,
        cadenceConfig: settingsOverride.cadenceConfig
          ? { ...baseSettings.cadenceConfig, ...settingsOverride.cadenceConfig }
          : baseSettings.cadenceConfig,
        customColors: settingsOverride.customColors
          ? { ...baseSettings.customColors, ...settingsOverride.customColors }
          : baseSettings.customColors,
      }
    : baseSettings;
  const cues = tokenizeScript(
    initialScript,
    settings.cadenceMode,
    settings.cadenceConfig,
    settings.unitMode,
  );
  return {
    script: initialScript,
    cues,
    currentCueIndex: 0,
    playback: { kind: "idle" },
    settings,
    exportState: { kind: "idle" },
  };
}

function clampCueIndex(index: number, totalCues: number): number {
  if (totalCues <= 0) {
    return 0;
  }
  return Math.min(totalCues - 1, Math.max(0, Math.round(index)));
}

export function reduceAppState(state: AppState, event: AppEvent): AppState {
  switch (event.type) {
    case "SET_SCRIPT": {
      const cues = tokenizeScript(
        event.script,
        state.settings.cadenceMode,
        state.settings.cadenceConfig,
        state.settings.unitMode,
      );
      return {
        ...state,
        script: event.script,
        cues,
        currentCueIndex: clampCueIndex(state.currentCueIndex, cues.length),
        playback: cues.length === 0 ? { kind: "idle" } : state.playback,
      };
    }

    case "UPDATE_SETTINGS": {
      const nextSettings: RenderSettings = {
        ...state.settings,
        ...event.patch,
        wpm: event.patch.wpm !== undefined ? clampWpm(event.patch.wpm) : state.settings.wpm,
      };
      const needsRetokenize =
        nextSettings.cadenceMode !== state.settings.cadenceMode ||
        nextSettings.cadenceConfig !== state.settings.cadenceConfig ||
        nextSettings.unitMode !== state.settings.unitMode;
      const cues = needsRetokenize
        ? tokenizeScript(
            state.script,
            nextSettings.cadenceMode,
            nextSettings.cadenceConfig,
            nextSettings.unitMode,
          )
        : state.cues;
      return {
        ...state,
        settings: nextSettings,
        cues,
        currentCueIndex: clampCueIndex(state.currentCueIndex, cues.length),
        playback: cues.length === 0 ? { kind: "idle" } : state.playback,
      };
    }

    case "UPDATE_CADENCE_CONFIG": {
      const nextConfig: CadenceConfig = {
        ...state.settings.cadenceConfig,
        ...event.patch,
      };
      const nextSettings: RenderSettings = {
        ...state.settings,
        cadenceConfig: nextConfig,
      };
      const cues = tokenizeScript(
        state.script,
        nextSettings.cadenceMode,
        nextSettings.cadenceConfig,
        nextSettings.unitMode,
      );
      return {
        ...state,
        settings: nextSettings,
        cues,
        currentCueIndex: clampCueIndex(state.currentCueIndex, cues.length),
        playback: cues.length === 0 ? { kind: "idle" } : state.playback,
      };
    }

    case "RESET_CADENCE_CONFIG": {
      const nextSettings: RenderSettings = {
        ...state.settings,
        cadenceConfig: DEFAULT_CADENCE_CONFIG,
      };
      const cues = tokenizeScript(
        state.script,
        nextSettings.cadenceMode,
        nextSettings.cadenceConfig,
        nextSettings.unitMode,
      );
      return {
        ...state,
        settings: nextSettings,
        cues,
        currentCueIndex: clampCueIndex(state.currentCueIndex, cues.length),
      };
    }

    case "PLAY": {
      if (state.cues.length === 0 || state.exportState.kind === "encoding") {
        return state;
      }
      return { ...state, playback: { kind: "playing" } };
    }

    case "PAUSE": {
      if (state.playback.kind !== "playing") {
        return state;
      }
      return { ...state, playback: { kind: "paused" } };
    }

    case "TOGGLE_PLAY": {
      if (state.playback.kind === "playing") {
        return { ...state, playback: { kind: "paused" } };
      }
      if (state.cues.length === 0 || state.exportState.kind === "encoding") {
        return state;
      }
      return { ...state, playback: { kind: "playing" } };
    }

    case "TICK": {
      if (state.playback.kind !== "playing" || state.cues.length <= 0) {
        return state;
      }
      return {
        ...state,
        currentCueIndex: (state.currentCueIndex + 1) % state.cues.length,
      };
    }

    case "SEEK": {
      return {
        ...state,
        currentCueIndex: clampCueIndex(event.cueIndex, state.cues.length),
        playback: state.playback.kind === "playing" ? { kind: "paused" } : state.playback,
      };
    }

    case "STEP": {
      if (state.cues.length <= 0) {
        return state;
      }
      const wrapped =
        (((state.currentCueIndex + event.delta) % state.cues.length) + state.cues.length) %
        state.cues.length;
      return {
        ...state,
        currentCueIndex: wrapped,
        playback: state.playback.kind === "playing" ? { kind: "paused" } : state.playback,
      };
    }

    case "EXPORT_START": {
      if (state.exportState.kind === "encoding") {
        return state;
      }
      return {
        ...state,
        playback: state.playback.kind === "playing" ? { kind: "paused" } : state.playback,
        exportState: {
          kind: "encoding",
          format: event.format,
          completedCues: 0,
          totalCues: event.totalCues,
        },
      };
    }

    case "EXPORT_PROGRESS": {
      if (state.exportState.kind !== "encoding") {
        return state;
      }
      return {
        ...state,
        exportState: {
          ...state.exportState,
          completedCues: Math.min(
            state.exportState.totalCues,
            Math.max(0, event.completedCues),
          ),
        },
      };
    }

    case "EXPORT_DONE": {
      return {
        ...state,
        exportState: {
          kind: "done",
          format: event.format,
          blobUrl: event.blobUrl,
          filename: event.filename,
          bytes: event.bytes,
        },
      };
    }

    case "EXPORT_ERROR": {
      return {
        ...state,
        exportState: {
          kind: "error",
          format: event.format,
          message: event.message,
        },
      };
    }

    case "EXPORT_RESET": {
      return {
        ...state,
        exportState: { kind: "idle" },
      };
    }
  }
}
