import "./styles/app.css";
import {
  createInitialState,
  DEFAULT_SAMPLE_TEXT,
  MAX_FPS,
  MIN_FPS,
  reduceAppState,
  type AppEvent,
  type AppState,
} from "./domain/state.ts";
import { countWords, formatDuration, resolveCueAtFrame } from "./domain/tokenizer.ts";
import {
  BUILTIN_FONTS,
  resolveCanvasSize,
  SIZE_PRESETS,
  THEME_PRESETS,
  type ExportFormat,
  type FontId,
  type SizePresetId,
  type ThemePresetId,
} from "./domain/types.ts";
import { isWebCodecsAvailable, runExport } from "./export/exportService.ts";
import { renderCueFrame } from "./render/frameRenderer.ts";
import { loadCustomFontFile } from "./ui/fontLoader.ts";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

function triggerDownload(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function mountApp(root: HTMLElement): void {
  const mp4Supported = isWebCodecsAvailable();
  let selectedFormat: ExportFormat = mp4Supported ? "mp4" : "gif";
  let state: AppState = createInitialState();
  let activeBlobUrl: string | null = null;
  let playbackTimer: number | null = null;

  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="topbar-inner">
          <h1 class="wordmark">text2vid</h1>
          <div class="topbar-actions">
            <button type="button" class="text-action" id="import-txt-btn">Import .txt</button>
            <input type="file" id="import-txt-input" accept=".txt,.md,text/plain" class="sr-only" />
            <div class="export-group">
              <div class="segmented" role="radiogroup" aria-label="Export format">
                <label class="segmented-option">
                  <input type="radio" name="export-format" value="gif" />
                  <span>GIF</span>
                </label>
                <label class="segmented-option">
                  <input type="radio" name="export-format" value="mp4" />
                  <span>MP4</span>
                </label>
              </div>
              <button type="button" class="primary-btn" id="export-btn">Export</button>
            </div>
          </div>
        </div>
      </header>

      <main class="workspace">
        <section class="stage-section" aria-label="Preview stage">
          <div class="stage-frame">
            <canvas id="preview-canvas" class="preview-canvas" width="600" height="150"></canvas>
          </div>

          <div class="transport">
            <div class="transport-controls">
              <button type="button" class="icon-btn" id="play-btn">Play</button>
              <button type="button" class="icon-btn" id="prev-btn" aria-label="Previous frame">Prev</button>
              <button type="button" class="icon-btn" id="next-btn" aria-label="Next frame">Next</button>
            </div>
            <input
              type="range"
              id="scrubber"
              class="scrubber"
              min="0"
              max="0"
              value="0"
              aria-label="Timeline scrubber"
            />
            <span class="tabular-readout" id="frame-readout">0 / 0 · 0.0s</span>
          </div>

          <div class="status-bar" id="status-bar" hidden>
            <span id="status-message"></span>
            <a class="status-link" id="status-download" hidden>Download</a>
          </div>
        </section>

        <section class="workbench-grid" aria-label="Editor and settings">
          <div class="pane">
            <div class="pane-header">
              <h2 class="pane-title">Script</h2>
              <div class="pane-meta">
                <span id="script-stats">0 words · 0 frames</span>
                <button type="button" class="link-btn" id="reset-sample-btn">Reset sample</button>
              </div>
            </div>
            <textarea
              id="script-input"
              class="script-input"
              spellcheck="false"
              placeholder="Paste text or drop a .txt file here..."
              aria-label="Script text"
            ></textarea>
          </div>

          <div class="pane">
            <div class="pane-header">
              <h2 class="pane-title">Settings</h2>
            </div>

            <div class="controls-list">
              <div class="control-row">
                <label class="control-label" for="fps-range">Speed</label>
                <div class="control-value">
                  <input
                    type="range"
                    id="fps-range"
                    class="range-input"
                    min="${MIN_FPS}"
                    max="${MAX_FPS}"
                    value="${state.settings.fps}"
                  />
                  <span class="tabular-readout" id="fps-readout">4 fps</span>
                </div>
              </div>

              <div class="control-row">
                <label class="control-label" for="size-select">Frame size</label>
                <div class="control-value">
                  <select id="size-select" class="select-input"></select>
                </div>
              </div>

              <div class="control-row">
                <span class="control-label">Palette</span>
                <div class="segmented" id="theme-group" role="radiogroup" aria-label="Canvas palette"></div>
              </div>

              <div class="custom-colors" id="custom-colors" hidden>
                <label class="swatch-field">
                  <span>Bg</span>
                  <input type="color" id="color-bg" value="#ffffff" />
                </label>
                <label class="swatch-field">
                  <span>Text</span>
                  <input type="color" id="color-fg" value="#111111" />
                </label>
                <label class="swatch-field">
                  <span>Focus</span>
                  <input type="color" id="color-accent" value="#dc2626" />
                </label>
              </div>

              <div class="control-row">
                <label class="control-label" for="font-select">Typeface</label>
                <div class="control-value">
                  <select id="font-select" class="select-input"></select>
                  <button type="button" class="link-btn" id="upload-font-btn">Load font</button>
                  <input
                    type="file"
                    id="upload-font-input"
                    accept=".ttf,.otf,.woff,.woff2"
                    class="sr-only"
                  />
                </div>
              </div>

              <div class="control-row">
                <label class="control-label" for="orp-toggle">Focal highlight</label>
                <label class="switch">
                  <input type="checkbox" id="orp-toggle" />
                  <span class="switch-track"></span>
                </label>
              </div>

              <div class="control-row">
                <label class="control-label" for="pause-toggle">Punctuation pauses</label>
                <label class="switch">
                  <input type="checkbox" id="pause-toggle" />
                  <span class="switch-track"></span>
                </label>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>("#preview-canvas")!;
  const ctx = canvas.getContext("2d")!;
  const importTxtBtn = root.querySelector<HTMLButtonElement>("#import-txt-btn")!;
  const importTxtInput = root.querySelector<HTMLInputElement>("#import-txt-input")!;
  const exportFormatInputs = root.querySelectorAll<HTMLInputElement>('input[name="export-format"]');
  const exportBtn = root.querySelector<HTMLButtonElement>("#export-btn")!;
  const playBtn = root.querySelector<HTMLButtonElement>("#play-btn")!;
  const prevBtn = root.querySelector<HTMLButtonElement>("#prev-btn")!;
  const nextBtn = root.querySelector<HTMLButtonElement>("#next-btn")!;
  const scrubber = root.querySelector<HTMLInputElement>("#scrubber")!;
  const frameReadout = root.querySelector<HTMLSpanElement>("#frame-readout")!;
  const statusBar = root.querySelector<HTMLDivElement>("#status-bar")!;
  const statusMessage = root.querySelector<HTMLSpanElement>("#status-message")!;
  const statusDownload = root.querySelector<HTMLAnchorElement>("#status-download")!;
  const scriptStats = root.querySelector<HTMLSpanElement>("#script-stats")!;
  const resetSampleBtn = root.querySelector<HTMLButtonElement>("#reset-sample-btn")!;
  const scriptInput = root.querySelector<HTMLTextAreaElement>("#script-input")!;
  const fpsRange = root.querySelector<HTMLInputElement>("#fps-range")!;
  const fpsReadout = root.querySelector<HTMLSpanElement>("#fps-readout")!;
  const sizeSelect = root.querySelector<HTMLSelectElement>("#size-select")!;
  const themeGroup = root.querySelector<HTMLDivElement>("#theme-group")!;
  const customColorsRow = root.querySelector<HTMLDivElement>("#custom-colors")!;
  const colorBg = root.querySelector<HTMLInputElement>("#color-bg")!;
  const colorFg = root.querySelector<HTMLInputElement>("#color-fg")!;
  const colorAccent = root.querySelector<HTMLInputElement>("#color-accent")!;
  const fontSelect = root.querySelector<HTMLSelectElement>("#font-select")!;
  const uploadFontBtn = root.querySelector<HTMLButtonElement>("#upload-font-btn")!;
  const uploadFontInput = root.querySelector<HTMLInputElement>("#upload-font-input")!;
  const orpToggle = root.querySelector<HTMLInputElement>("#orp-toggle")!;
  const pauseToggle = root.querySelector<HTMLInputElement>("#pause-toggle")!;

  for (const preset of SIZE_PRESETS) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.label;
    sizeSelect.appendChild(opt);
  }

  const themeOptions: readonly { id: ThemePresetId; label: string }[] = [
    ...THEME_PRESETS.map((t) => ({ id: t.id, label: t.label })),
    { id: "custom", label: "Custom" },
  ];
  for (const option of themeOptions) {
    const label = document.createElement("label");
    label.className = "segmented-option";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "canvas-theme";
    radio.value = option.id;
    const span = document.createElement("span");
    span.textContent = option.label;
    label.append(radio, span);
    themeGroup.appendChild(label);
  }

  function populateFontSelect(): void {
    fontSelect.innerHTML = "";
    for (const font of BUILTIN_FONTS) {
      const opt = document.createElement("option");
      opt.value = font.id;
      opt.textContent = font.label;
      fontSelect.appendChild(opt);
    }
    if (state.settings.customFontLabel) {
      const customOpt = document.createElement("option");
      customOpt.value = "custom";
      customOpt.textContent = state.settings.customFontLabel;
      fontSelect.appendChild(customOpt);
    }
    fontSelect.value = state.settings.fontId;
  }

  function syncPlaybackLoop(prevPlaybackKind: AppState["playback"]["kind"], prevFps: number): void {
    const shouldRun = state.playback.kind === "playing";
    const intervalChanged = prevFps !== state.settings.fps;
    const kindChanged = prevPlaybackKind !== state.playback.kind;

    if (!shouldRun) {
      if (playbackTimer !== null) {
        window.clearInterval(playbackTimer);
        playbackTimer = null;
      }
      return;
    }

    if (playbackTimer === null || kindChanged || intervalChanged) {
      if (playbackTimer !== null) {
        window.clearInterval(playbackTimer);
      }
      const delayMs = Math.max(16, Math.round(1000 / state.settings.fps));
      playbackTimer = window.setInterval(() => {
        dispatch({ type: "TICK" });
      }, delayMs);
    }
  }

  function render(): void {
    const size = resolveCanvasSize(state.settings.sizePreset);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }

    const resolved = resolveCueAtFrame(state.cues, state.currentFrame);
    renderCueFrame(ctx, resolved ? resolved.cue : null, size, state.settings);

    const hasFrames = state.totalFrames > 0;
    const isEncoding = state.exportState.kind === "encoding";

    playBtn.textContent = state.playback.kind === "playing" ? "Pause" : "Play";
    playBtn.disabled = !hasFrames || isEncoding;
    prevBtn.disabled = !hasFrames || isEncoding;
    nextBtn.disabled = !hasFrames || isEncoding;

    scrubber.max = String(Math.max(0, state.totalFrames - 1));
    scrubber.value = String(state.currentFrame);
    scrubber.disabled = state.totalFrames <= 1 || isEncoding;

    const displayFrame = hasFrames ? state.currentFrame + 1 : 0;
    frameReadout.textContent = `${displayFrame} / ${state.totalFrames} · ${formatDuration(state.totalFrames, state.settings.fps)}`;

    const words = countWords(state.cues);
    scriptStats.textContent = `${words} ${words === 1 ? "word" : "words"} · ${state.totalFrames} ${state.totalFrames === 1 ? "frame" : "frames"}`;

    if (scriptInput.value !== state.script) {
      scriptInput.value = state.script;
    }

    fpsRange.value = String(state.settings.fps);
    fpsReadout.textContent = `${state.settings.fps} fps`;
    sizeSelect.value = state.settings.sizePreset;

    const themeRadios = themeGroup.querySelectorAll<HTMLInputElement>('input[name="canvas-theme"]');
    for (const radio of themeRadios) {
      radio.checked = radio.value === state.settings.themePreset;
    }
    customColorsRow.hidden = state.settings.themePreset !== "custom";
    colorBg.value = state.settings.customColors.background;
    colorFg.value = state.settings.customColors.foreground;
    colorAccent.value = state.settings.customColors.accent;

    orpToggle.checked = state.settings.orpEnabled;
    pauseToggle.checked = state.settings.punctuationPauses;
    fontSelect.value = state.settings.fontId;

    for (const radio of exportFormatInputs) {
      radio.checked = radio.value === selectedFormat;
      radio.disabled = isEncoding;
    }

    exportBtn.disabled = !hasFrames || isEncoding;
    if (state.exportState.kind === "encoding") {
      exportBtn.textContent = `Encoding ${state.exportState.completedFrames}/${state.exportState.totalFrames}`;
    } else {
      exportBtn.textContent = `Export ${selectedFormat.toUpperCase()}`;
    }

    if (state.exportState.kind === "idle") {
      statusBar.hidden = true;
      statusBar.removeAttribute("data-kind");
      statusDownload.hidden = true;
    } else if (state.exportState.kind === "encoding") {
      statusBar.hidden = false;
      statusBar.removeAttribute("data-kind");
      statusMessage.textContent = `Rendering ${state.exportState.format.toUpperCase()} (${state.exportState.completedFrames} / ${state.exportState.totalFrames} frames)...`;
      statusDownload.hidden = true;
    } else if (state.exportState.kind === "done") {
      statusBar.hidden = false;
      statusBar.removeAttribute("data-kind");
      statusMessage.textContent = `Ready: ${state.exportState.filename} (${formatBytes(state.exportState.bytes)})`;
      statusDownload.hidden = false;
      statusDownload.href = state.exportState.blobUrl;
      statusDownload.download = state.exportState.filename;
      statusDownload.textContent = "Download again";
    } else {
      statusBar.hidden = false;
      statusBar.dataset.kind = "error";
      statusMessage.textContent = state.exportState.message;
      statusDownload.hidden = true;
    }
  }

  function dispatch(event: AppEvent): void {
    const prevPlaybackKind = state.playback.kind;
    const prevFps = state.settings.fps;
    state = reduceAppState(state, event);
    syncPlaybackLoop(prevPlaybackKind, prevFps);
    render();
  }

  for (const radio of exportFormatInputs) {
    radio.addEventListener("change", () => {
      if (radio.checked && (radio.value === "gif" || radio.value === "mp4")) {
        selectedFormat = radio.value;
        if (state.exportState.kind !== "encoding") {
          dispatch({ type: "EXPORT_RESET" });
        } else {
          render();
        }
      }
    });
  }

  importTxtBtn.addEventListener("click", () => importTxtInput.click());
  importTxtInput.addEventListener("change", async () => {
    const file = importTxtInput.files?.[0];
    importTxtInput.value = "";
    if (!file) {
      return;
    }
    const text = await file.text();
    dispatch({ type: "SET_SCRIPT", script: text });
  });

  scriptInput.addEventListener("input", () => {
    dispatch({ type: "SET_SCRIPT", script: scriptInput.value });
  });

  scriptInput.addEventListener("dragover", (e) => {
    e.preventDefault();
    scriptInput.dataset.drag = "true";
  });

  scriptInput.addEventListener("dragleave", () => {
    delete scriptInput.dataset.drag;
  });

  scriptInput.addEventListener("drop", async (e) => {
    e.preventDefault();
    delete scriptInput.dataset.drag;
    const file = e.dataTransfer?.files?.[0];
    if (!file) {
      return;
    }
    const text = await file.text();
    dispatch({ type: "SET_SCRIPT", script: text });
  });

  resetSampleBtn.addEventListener("click", () => {
    dispatch({ type: "SET_SCRIPT", script: DEFAULT_SAMPLE_TEXT });
  });

  playBtn.addEventListener("click", () => dispatch({ type: "TOGGLE_PLAY" }));
  prevBtn.addEventListener("click", () => dispatch({ type: "STEP", delta: -1 }));
  nextBtn.addEventListener("click", () => dispatch({ type: "STEP", delta: 1 }));
  scrubber.addEventListener("input", () => {
    dispatch({ type: "SEEK", frame: Number(scrubber.value) });
  });

  fpsRange.addEventListener("input", () => {
    dispatch({ type: "UPDATE_SETTINGS", patch: { fps: Number(fpsRange.value) } });
  });

  sizeSelect.addEventListener("change", () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: { sizePreset: sizeSelect.value as SizePresetId },
    });
  });

  themeGroup.addEventListener("change", (e) => {
    const target = e.target as HTMLInputElement;
    if (target.name === "canvas-theme") {
      dispatch({
        type: "UPDATE_SETTINGS",
        patch: { themePreset: target.value as ThemePresetId },
      });
    }
  });

  const handleCustomColorInput = () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: {
        themePreset: "custom",
        customColors: {
          background: colorBg.value,
          foreground: colorFg.value,
          accent: colorAccent.value,
        },
      },
    });
  };
  colorBg.addEventListener("input", handleCustomColorInput);
  colorFg.addEventListener("input", handleCustomColorInput);
  colorAccent.addEventListener("input", handleCustomColorInput);

  fontSelect.addEventListener("change", () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: { fontId: fontSelect.value as FontId },
    });
  });

  uploadFontBtn.addEventListener("click", () => uploadFontInput.click());
  uploadFontInput.addEventListener("change", async () => {
    const file = uploadFontInput.files?.[0];
    uploadFontInput.value = "";
    if (!file) {
      return;
    }
    try {
      const loaded = await loadCustomFontFile(file);
      state = reduceAppState(state, {
        type: "UPDATE_SETTINGS",
        patch: {
          fontId: "custom",
          customFontFamily: loaded.family,
          customFontLabel: loaded.label,
        },
      });
      populateFontSelect();
      render();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load font file.";
      dispatch({ type: "EXPORT_ERROR", format: selectedFormat, message });
    }
  });

  orpToggle.addEventListener("change", () => {
    dispatch({ type: "UPDATE_SETTINGS", patch: { orpEnabled: orpToggle.checked } });
  });

  pauseToggle.addEventListener("change", () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: { punctuationPauses: pauseToggle.checked },
    });
  });

  exportBtn.addEventListener("click", async () => {
    if (state.exportState.kind === "encoding" || state.totalFrames === 0) {
      return;
    }

    const format = selectedFormat;
    const size = resolveCanvasSize(state.settings.sizePreset);
    const cues = state.cues;
    const settings = state.settings;

    if (activeBlobUrl) {
      URL.revokeObjectURL(activeBlobUrl);
      activeBlobUrl = null;
    }

    dispatch({ type: "EXPORT_START", format, totalFrames: state.totalFrames });

    try {
      const result = await runExport(format, cues, size, settings, (completedFrames) => {
        dispatch({ type: "EXPORT_PROGRESS", completedFrames });
      });
      activeBlobUrl = result.blobUrl;
      dispatch({
        type: "EXPORT_DONE",
        format,
        blobUrl: result.blobUrl,
        filename: result.filename,
        bytes: result.bytes,
      });
      triggerDownload(result.blobUrl, result.filename);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Export failed.";
      dispatch({ type: "EXPORT_ERROR", format, message });
    }
  });

  window.addEventListener("keydown", (e) => {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") {
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      dispatch({ type: "TOGGLE_PLAY" });
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      dispatch({ type: "STEP", delta: -1 });
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      dispatch({ type: "STEP", delta: 1 });
    }
  });

  populateFontSelect();
  render();

  void document.fonts.ready.then(() => {
    render();
  });
}

const appRoot = document.getElementById("app");
if (appRoot) {
  mountApp(appRoot);
}
