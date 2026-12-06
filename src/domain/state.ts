import { countTotalFrames, tokenizeScript } from "./tokenizer.ts";
import type {
  ExportFormat,
  ExportState,
  PlaybackState,
  RenderSettings,
  TokenCue,
} from "./types.ts";

export const MIN_FPS = 1;
export const MAX_FPS = 30;

export const DEFAULT_SAMPLE_TEXT =
  "This is a sample text to demonstrate the use of this script.\nHave fun using it.";

export interface AppState {
  readonly script: string;
  readonly cues: readonly TokenCue[];
  readonly totalFrames: number;
  readonly currentFrame: number;
  readonly playback: PlaybackState;
  readonly settings: RenderSettings;
  readonly exportState: ExportState;
}

export type AppEvent =
  | { readonly type: "SET_SCRIPT"; readonly script: string }
  | { readonly type: "UPDATE_SETTINGS"; readonly patch: Partial<RenderSettings> }
  | { readonly type: "PLAY" }
  | { readonly type: "PAUSE" }
  | { readonly type: "TOGGLE_PLAY" }
  | { readonly type: "TICK" }
  | { readonly type: "SEEK"; readonly frame: number }
  | { readonly type: "STEP"; readonly delta: number }
  | { readonly type: "EXPORT_START"; readonly format: ExportFormat; readonly totalFrames: number }
  | { readonly type: "EXPORT_PROGRESS"; readonly completedFrames: number }
  | {
      readonly type: "EXPORT_DONE";
      readonly format: ExportFormat;
      readonly blobUrl: string;
      readonly filename: string;
      readonly bytes: number;
    }
  | { readonly type: "EXPORT_ERROR"; readonly format: ExportFormat; readonly message: string }
  | { readonly type: "EXPORT_RESET" };

export function clampFps(value: number): number {
  if (!Number.isFinite(value)) {
    return 4;
  }
  return Math.min(MAX_FPS, Math.max(MIN_FPS, Math.round(value)));
}

export function createInitialState(initialScript = DEFAULT_SAMPLE_TEXT): AppState {
  const settings: RenderSettings = {
    fps: 4,
    sizePreset: "classic",
    themePreset: "gallery",
    customColors: { background: "#FFFFFF", foreground: "#111111", accent: "#DC2626" },
    fontId: "sample",
    customFontFamily: null,
    customFontLabel: null,
    orpEnabled: true,
    punctuationPauses: true,
  };
  const cues = tokenizeScript(initialScript, settings.punctuationPauses);
  return {
    script: initialScript,
    cues,
    totalFrames: countTotalFrames(cues),
    currentFrame: 0,
    playback: { kind: "idle" },
    settings,
    exportState: { kind: "idle" },
  };
}

function clampFrame(frame: number, totalFrames: number): number {
  if (totalFrames <= 0) {
    return 0;
  }
  return Math.min(totalFrames - 1, Math.max(0, Math.round(frame)));
}

export function reduceAppState(state: AppState, event: AppEvent): AppState {
  switch (event.type) {
    case "SET_SCRIPT": {
      const cues = tokenizeScript(event.script, state.settings.punctuationPauses);
      const totalFrames = countTotalFrames(cues);
      return {
        ...state,
        script: event.script,
        cues,
        totalFrames,
        currentFrame: clampFrame(state.currentFrame, totalFrames),
        playback: totalFrames === 0 ? { kind: "idle" } : state.playback,
      };
    }

    case "UPDATE_SETTINGS": {
      const nextSettings: RenderSettings = {
        ...state.settings,
        ...event.patch,
        fps: event.patch.fps !== undefined ? clampFps(event.patch.fps) : state.settings.fps,
      };
      const needsRetokenize =
        nextSettings.punctuationPauses !== state.settings.punctuationPauses;
      const cues = needsRetokenize
        ? tokenizeScript(state.script, nextSettings.punctuationPauses)
        : state.cues;
      const totalFrames = needsRetokenize ? countTotalFrames(cues) : state.totalFrames;
      return {
        ...state,
        settings: nextSettings,
        cues,
        totalFrames,
        currentFrame: clampFrame(state.currentFrame, totalFrames),
        playback: totalFrames === 0 ? { kind: "idle" } : state.playback,
      };
    }

    case "PLAY": {
      if (state.totalFrames === 0 || state.exportState.kind === "encoding") {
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
      if (state.totalFrames === 0 || state.exportState.kind === "encoding") {
        return state;
      }
      return { ...state, playback: { kind: "playing" } };
    }

    case "TICK": {
      if (state.playback.kind !== "playing" || state.totalFrames <= 0) {
        return state;
      }
      return {
        ...state,
        currentFrame: (state.currentFrame + 1) % state.totalFrames,
      };
    }

    case "SEEK": {
      return {
        ...state,
        currentFrame: clampFrame(event.frame, state.totalFrames),
        playback: state.playback.kind === "playing" ? { kind: "paused" } : state.playback,
      };
    }

    case "STEP": {
      if (state.totalFrames <= 0) {
        return state;
      }
      const wrapped =
        (((state.currentFrame + event.delta) % state.totalFrames) + state.totalFrames) %
        state.totalFrames;
      return {
        ...state,
        currentFrame: wrapped,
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
          completedFrames: 0,
          totalFrames: event.totalFrames,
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
          completedFrames: Math.min(
            state.exportState.totalFrames,
            Math.max(0, event.completedFrames),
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
