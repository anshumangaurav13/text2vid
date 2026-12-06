import "./styles/app.css";
import { clamp01, computeCuePose, SETTLED_POSE } from "./domain/motion.ts";
import { buildStreamTimeline, type StreamTimeline } from "./domain/streamTimeline.ts";
import {
  createInitialState,
  DEFAULT_SAMPLE_TEXT,
  MAX_WPM,
  MIN_WPM,
  reduceAppState,
  SAMPLE_PRESETS,
  type AppEvent,
  type AppState,
} from "./domain/state.ts";
import {
  computeCueDurationMs,
  computeElapsedMsBeforeCue,
  computeTotalDurationMs,
  countWords,
  formatDurationMs,
} from "./domain/tokenizer.ts";
import {
  BUILTIN_FONTS,
  isContinuousStreamMotion,
  isCueInQuote,
  MOTION_PRESETS,
  resolveCanvasSize,
  SIZE_PRESETS,
  THEME_PRESETS,
  type CadenceConfig,
  type CadenceMode,
  type ExportFormat,
  type FontId,
  type MotionMode,
  type SizePresetId,
  type ThemePresetId,
  type UnitMode,
} from "./domain/types.ts";

interface CadenceSliderSpec {
  readonly key: keyof CadenceConfig;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly isBoost?: boolean;
}

const CADENCE_SLIDERS: readonly CadenceSliderSpec[] = [
  { key: "longWordBoost", label: "Long word boost", min: 0, max: 0.8, step: 0.05, isBoost: true },
  { key: "clauseHold", label: "Clause hold", min: 1, max: 2.5, step: 0.05 },
  { key: "clauseGap", label: "Clause gap", min: 0, max: 1.5, step: 0.05 },
  { key: "sentenceHold", label: "Sentence hold", min: 1, max: 2.5, step: 0.05 },
  { key: "sentenceGap", label: "Sentence gap", min: 0, max: 2.5, step: 0.05 },
  { key: "paragraphGap", label: "Paragraph gap", min: 0, max: 3.5, step: 0.05 },
];
import { isWebCodecsAvailable, runExport, type FontPayload } from "./export/exportService.ts";
import { renderCueFrame } from "./render/frameRenderer.ts";
import {
  prepareStreamLayout,
  renderPreparedStreamFrame,
  type PreparedStreamLayout,
} from "./render/streamRenderer.ts";
import { attachSmoothDisclosure } from "./ui/disclosure.ts";
import { ensureSampleFontLoaded, loadCustomFontFile } from "./ui/fontLoader.ts";
import { loadStoredSettings, saveStoredSettings } from "./ui/storage.ts";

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
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const storedSettings = loadStoredSettings();
  let selectedFormat: ExportFormat = mp4Supported ? "mp4" : "gif";
  let state: AppState = createInitialState(
    DEFAULT_SAMPLE_TEXT,
    prefersReducedMotion,
    storedSettings,
  );
  let activeBlobUrl: string | null = null;
  let activeExportAbort: AbortController | null = null;
  let customFontBuffer: ArrayBuffer | null = null;
  let sampleFontBuffer: ArrayBuffer | null = null;
  let rafId: number | null = null;
  let cueStartedAt = 0;
  let cachedTimelineKey = "";
  let cachedTimeline: StreamTimeline = buildStreamTimeline(state.cues, state.settings.wpm);
  let cachedLayoutKey = "";
  let cachedStreamLayout: PreparedStreamLayout | null = null;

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
              <button type="button" class="icon-btn" id="prev-btn" aria-label="Previous cue">Prev</button>
              <button type="button" class="icon-btn" id="next-btn" aria-label="Next cue">Next</button>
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
            <span class="tabular-readout" id="frame-readout">0 / 0 · 0.0s / 0.0s</span>
          </div>

          <div class="status-bar" id="status-bar" hidden>
            <span id="status-message"></span>
            <button type="button" class="link-btn" id="status-cancel" hidden>Cancel</button>
            <a class="status-link" id="status-download" hidden>Download</a>
          </div>
        </section>

        <section class="workbench-grid" aria-label="Editor and settings">
          <div class="pane">
            <div class="pane-header">
              <h2 class="pane-title">Script</h2>
              <div class="pane-meta">
                <span id="script-stats">0 words · 0.0s</span>
                <select id="sample-select" class="select-input" aria-label="Load sample preset"></select>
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
                <label class="control-label" for="wpm-range">Speed</label>
                <div class="control-value">
                  <input
                    type="range"
                    id="wpm-range"
                    class="range-input"
                    min="${MIN_WPM}"
                    max="${MAX_WPM}"
                    step="10"
                    value="${state.settings.wpm}"
                  />
                  <span class="tabular-readout" id="wpm-readout">240 wpm</span>
                </div>
              </div>

              <div class="control-row">
                <span class="control-label">Grouping</span>
                <div class="segmented" id="unit-group" role="radiogroup" aria-label="Text grouping">
                  <label class="segmented-option">
                    <input type="radio" name="unit-mode" value="word" />
                    <span>Word</span>
                  </label>
                  <label class="segmented-option">
                    <input type="radio" name="unit-mode" value="phrase" />
                    <span>Phrase</span>
                  </label>
                </div>
              </div>

              <div class="control-row">
                <span class="control-label">Cadence</span>
                <div class="segmented" id="cadence-group" role="radiogroup" aria-label="Reading cadence">
                  <label class="segmented-option">
                    <input type="radio" name="cadence-mode" value="natural" />
                    <span>Natural</span>
                  </label>
                  <label class="segmented-option">
                    <input type="radio" name="cadence-mode" value="uniform" />
                    <span>Uniform</span>
                  </label>
                </div>
              </div>

              <details class="cadence-tuning" id="cadence-tuning">
                <summary class="cadence-summary">Cadence multipliers</summary>
                <div class="cadence-body">
                  <div class="cadence-tuning-header">
                    <div class="cadence-tuning-actions">
                      <button type="button" class="link-btn" id="copy-cadence-btn">Copy values</button>
                      <button type="button" class="link-btn" id="reset-cadence-btn">Reset</button>
                    </div>
                  </div>
                  <div id="cadence-sliders"></div>
                </div>
              </details>

              <div class="control-row">
                <label class="control-label" for="motion-select">Motion</label>
                <div class="control-value">
                  <select id="motion-select" class="select-input"></select>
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
                <label class="control-label" for="editorial-toggle">Editorial punctuation</label>
                <label class="switch">
                  <input type="checkbox" id="editorial-toggle" />
                  <span class="switch-track"></span>
                </label>
              </div>

              <div class="control-row">
                <label class="control-label" for="progress-toggle">Progress bar</label>
                <label class="switch">
                  <input type="checkbox" id="progress-toggle" />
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
  const statusCancel = root.querySelector<HTMLButtonElement>("#status-cancel")!;
  const statusDownload = root.querySelector<HTMLAnchorElement>("#status-download")!;
  const scriptStats = root.querySelector<HTMLSpanElement>("#script-stats")!;
  const sampleSelect = root.querySelector<HTMLSelectElement>("#sample-select")!;
  const scriptInput = root.querySelector<HTMLTextAreaElement>("#script-input")!;
  const wpmRange = root.querySelector<HTMLInputElement>("#wpm-range")!;
  const wpmReadout = root.querySelector<HTMLSpanElement>("#wpm-readout")!;
  const unitInputs = root.querySelectorAll<HTMLInputElement>('input[name="unit-mode"]');
  const cadenceInputs = root.querySelectorAll<HTMLInputElement>('input[name="cadence-mode"]');
  const cadenceTuning = root.querySelector<HTMLDetailsElement>("#cadence-tuning")!;
  const cadenceSlidersHost = root.querySelector<HTMLDivElement>("#cadence-sliders")!;
  const copyCadenceBtn = root.querySelector<HTMLButtonElement>("#copy-cadence-btn")!;
  const resetCadenceBtn = root.querySelector<HTMLButtonElement>("#reset-cadence-btn")!;
  const motionSelect = root.querySelector<HTMLSelectElement>("#motion-select")!;
  const sizeSelect = root.querySelector<HTMLSelectElement>("#size-select")!;
  const shellEl = root.querySelector<HTMLDivElement>(".shell")!;
  const themeGroup = root.querySelector<HTMLDivElement>("#theme-group")!;
  const customColorsRow = root.querySelector<HTMLDivElement>("#custom-colors")!;
  const colorBg = root.querySelector<HTMLInputElement>("#color-bg")!;
  const colorFg = root.querySelector<HTMLInputElement>("#color-fg")!;
  const colorAccent = root.querySelector<HTMLInputElement>("#color-accent")!;
  const fontSelect = root.querySelector<HTMLSelectElement>("#font-select")!;
  const uploadFontBtn = root.querySelector<HTMLButtonElement>("#upload-font-btn")!;
  const uploadFontInput = root.querySelector<HTMLInputElement>("#upload-font-input")!;
  const orpToggle = root.querySelector<HTMLInputElement>("#orp-toggle")!;
  const editorialToggle = root.querySelector<HTMLInputElement>("#editorial-toggle")!;
  const progressToggle = root.querySelector<HTMLInputElement>("#progress-toggle")!;

  const cadenceControls = new Map<
    keyof CadenceConfig,
    { input: HTMLInputElement; readout: HTMLSpanElement; spec: CadenceSliderSpec }
  >();

  for (const spec of CADENCE_SLIDERS) {
    const row = document.createElement("div");
    row.className = "cadence-row";

    const label = document.createElement("label");
    label.className = "control-label";
    const inputId = `cadence-${spec.key}`;
    label.htmlFor = inputId;
    label.textContent = spec.label;

    const valueWrap = document.createElement("div");
    valueWrap.className = "control-value";

    const input = document.createElement("input");
    input.type = "range";
    input.id = inputId;
    input.className = "range-input";
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);

    const readout = document.createElement("span");
    readout.className = "cadence-readout";

    input.addEventListener("input", () => {
      dispatch({
        type: "UPDATE_CADENCE_CONFIG",
        patch: { [spec.key]: Number(input.value) },
      });
    });

    valueWrap.append(input, readout);
    row.append(label, valueWrap);
    cadenceSlidersHost.appendChild(row);
    cadenceControls.set(spec.key, { input, readout, spec });
  }

  for (const preset of MOTION_PRESETS) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.label;
    motionSelect.appendChild(opt);
  }

  for (const preset of SIZE_PRESETS) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.label;
    sizeSelect.appendChild(opt);
  }

  for (const preset of SAMPLE_PRESETS) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.label;
    sampleSelect.appendChild(opt);
  }
  const customSampleOpt = document.createElement("option");
  customSampleOpt.value = "custom";
  customSampleOpt.textContent = "Custom text";
  customSampleOpt.hidden = true;
  sampleSelect.appendChild(customSampleOpt);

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

  function stopPlaybackLoop(): void {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function getStreamTimeline(): StreamTimeline {
    const key = `${state.cues.length}:${state.settings.wpm}:${state.script}:${state.settings.cadenceMode}:${state.settings.unitMode}:${JSON.stringify(state.settings.cadenceConfig)}`;
    if (key !== cachedTimelineKey) {
      cachedTimeline = buildStreamTimeline(state.cues, state.settings.wpm);
      cachedTimelineKey = key;
    }
    return cachedTimeline;
  }

  function getPreparedStreamLayout(size: { width: number; height: number }): {
    timeline: StreamTimeline;
    layout: PreparedStreamLayout;
  } {
    const timeline = getStreamTimeline();
    const layoutKey = `${cachedTimelineKey}:${size.width}x${size.height}:${state.settings.motionMode}:${state.settings.fontId}:${state.settings.customFontFamily ?? ""}:${state.settings.editorialStyling}`;
    if (!cachedStreamLayout || layoutKey !== cachedLayoutKey) {
      cachedStreamLayout = prepareStreamLayout(ctx, timeline, size, state.settings);
      cachedLayoutKey = layoutKey;
    }
    return { timeline, layout: cachedStreamLayout };
  }

  function renderCanvasAt(cueProgress: number | null): void {
    const size = resolveCanvasSize(state.settings.sizePreset);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }

    const totalCues = state.cues.length;
    const currentCue = totalCues > 0 ? (state.cues[state.currentCueIndex] ?? null) : null;
    const cueDurationMs = currentCue ? computeCueDurationMs(currentCue, state.settings.wpm) : 250;

    if (isContinuousStreamMotion(state.settings.motionMode)) {
      const { timeline, layout } = getPreparedStreamLayout(size);
      const cueStartMs = timeline.cueStartTimesMs[state.currentCueIndex] ?? 0;
      const offsetMs = (cueProgress !== null ? cueProgress : 0.5) * cueDurationMs;
      renderPreparedStreamFrame(ctx, layout, cueStartMs + offsetMs, size, state.settings);
      return;
    }

    const prevCue =
      totalCues > 1
        ? (state.cues[(state.currentCueIndex - 1 + totalCues) % totalCues] ?? null)
        : null;
    const prevInQuote =
      state.currentCueIndex > 0 && prevCue ? isCueInQuote(prevCue) : false;

    const isAnimated = state.settings.motionMode !== "instant" && cueProgress !== null;
    const pose = isAnimated
      ? computeCuePose(
          currentCue,
          cueProgress,
          cueDurationMs,
          state.settings.motionMode,
          prevInQuote,
        )
      : SETTLED_POSE;

    const progressFraction = cueProgress !== null ? cueProgress : 1;
    const progressRatio =
      totalCues > 0 ? (state.currentCueIndex + progressFraction) / totalCues : 0;

    renderCueFrame(ctx, currentCue, size, state.settings, progressRatio, pose);
  }

  function stepPlaybackFrame(now: number): void {
    if (state.playback.kind !== "playing" || state.cues.length === 0) {
      stopPlaybackLoop();
      return;
    }

    let currentCue = state.cues[state.currentCueIndex];
    let cueDurationMs = currentCue ? computeCueDurationMs(currentCue, state.settings.wpm) : 250;
    const elapsed = now - cueStartedAt;

    if (elapsed >= cueDurationMs) {
      state = reduceAppState(state, { type: "TICK" });
      cueStartedAt = now - Math.min(elapsed - cueDurationMs, 40);
      currentCue = state.cues[state.currentCueIndex];
      cueDurationMs = currentCue ? computeCueDurationMs(currentCue, state.settings.wpm) : 250;
      renderUi();
    }

    const cueProgress = clamp01((now - cueStartedAt) / Math.max(1, cueDurationMs));
    renderCanvasAt(cueProgress);
    rafId = window.requestAnimationFrame(stepPlaybackFrame);
  }

  function syncPlaybackLoop(prevPlaybackKind: AppState["playback"]["kind"]): void {
    if (state.playback.kind !== "playing" || state.cues.length === 0) {
      stopPlaybackLoop();
      return;
    }

    if (prevPlaybackKind !== "playing" || rafId === null) {
      cueStartedAt = performance.now();
      rafId = window.requestAnimationFrame(stepPlaybackFrame);
    }
  }

  function renderUi(): void {
    const totalCues = state.cues.length;
    const hasCues = totalCues > 0;
    const isEncoding = state.exportState.kind === "encoding";

    if (state.playback.kind === "playing") {
      shellEl.dataset.playing = "true";
    } else {
      delete shellEl.dataset.playing;
    }

    playBtn.textContent = state.playback.kind === "playing" ? "Pause" : "Play";
    playBtn.disabled = !hasCues || isEncoding;
    prevBtn.disabled = !hasCues || isEncoding;
    nextBtn.disabled = !hasCues || isEncoding;

    scrubber.max = String(Math.max(0, totalCues - 1));
    scrubber.value = String(state.currentCueIndex);
    scrubber.disabled = totalCues <= 1 || isEncoding;

    const totalDurationMs = computeTotalDurationMs(state.cues, state.settings.wpm);
    const elapsedMs = hasCues
      ? computeElapsedMsBeforeCue(state.cues, state.currentCueIndex, state.settings.wpm)
      : 0;
    const displayCue = hasCues ? state.currentCueIndex + 1 : 0;
    frameReadout.textContent = `${displayCue} / ${totalCues} · ${formatDurationMs(elapsedMs)} / ${formatDurationMs(totalDurationMs)}`;

    const words = countWords(state.cues);
    scriptStats.textContent = `${words} ${words === 1 ? "word" : "words"} · ${formatDurationMs(totalDurationMs)}`;

    const matchedSample = SAMPLE_PRESETS.find((preset) => preset.text === state.script);
    sampleSelect.value = matchedSample ? matchedSample.id : "custom";

    if (scriptInput.value !== state.script) {
      scriptInput.value = state.script;
    }

    wpmRange.value = String(state.settings.wpm);
    wpmReadout.textContent = `${state.settings.wpm} wpm`;

    for (const radio of unitInputs) {
      radio.checked = radio.value === state.settings.unitMode;
    }

    for (const radio of cadenceInputs) {
      radio.checked = radio.value === state.settings.cadenceMode;
    }

    motionSelect.value = state.settings.motionMode;

    cadenceTuning.hidden = state.settings.cadenceMode !== "natural";
    const baseMs = 60_000 / Math.max(1, state.settings.wpm);
    for (const [key, control] of cadenceControls) {
      const value = state.settings.cadenceConfig[key];
      control.input.value = String(value);
      const ms = Math.round(baseMs * value);
      const prefix = control.spec.isBoost ? "+" : "";
      control.readout.textContent = `${prefix}${value.toFixed(2)}x · ${ms}ms`;
    }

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
    editorialToggle.checked = state.settings.editorialStyling;
    progressToggle.checked = state.settings.progressBar;
    fontSelect.value = state.settings.fontId;

    for (const radio of exportFormatInputs) {
      radio.checked = radio.value === selectedFormat;
      radio.disabled = isEncoding;
    }

    exportBtn.disabled = !hasCues || isEncoding;
    if (state.exportState.kind === "encoding") {
      exportBtn.textContent = `Encoding ${state.exportState.completedCues}/${state.exportState.totalCues}`;
    } else {
      exportBtn.textContent = `Export ${selectedFormat.toUpperCase()}`;
    }

    if (state.exportState.kind === "idle") {
      statusBar.hidden = true;
      statusBar.removeAttribute("data-kind");
      delete statusBar.dataset.encoding;
      statusBar.style.removeProperty("--export-progress");
      statusCancel.hidden = true;
      statusDownload.hidden = true;
    } else if (state.exportState.kind === "encoding") {
      statusBar.hidden = false;
      statusBar.removeAttribute("data-kind");
      statusBar.dataset.encoding = "true";
      const pct =
        state.exportState.totalCues > 0
          ? Math.round((state.exportState.completedCues / state.exportState.totalCues) * 100)
          : 0;
      statusBar.style.setProperty("--export-progress", `${pct}%`);
      statusMessage.textContent = `Rendering ${state.exportState.format.toUpperCase()} (${state.exportState.completedCues} / ${state.exportState.totalCues} cues)...`;
      statusCancel.hidden = false;
      statusDownload.hidden = true;
    } else if (state.exportState.kind === "done") {
      statusBar.hidden = false;
      statusBar.removeAttribute("data-kind");
      delete statusBar.dataset.encoding;
      statusBar.style.removeProperty("--export-progress");
      statusMessage.textContent = `Ready: ${state.exportState.filename} (${formatBytes(state.exportState.bytes)})`;
      statusCancel.hidden = true;
      statusDownload.hidden = false;
      statusDownload.href = state.exportState.blobUrl;
      statusDownload.download = state.exportState.filename;
      statusDownload.textContent = "Download again";
    } else {
      statusBar.hidden = false;
      statusBar.dataset.kind = "error";
      delete statusBar.dataset.encoding;
      statusBar.style.removeProperty("--export-progress");
      statusMessage.textContent = state.exportState.message;
      statusCancel.hidden = true;
      statusDownload.hidden = true;
    }
  }

  function render(): void {
    renderUi();
    if (state.playback.kind !== "playing") {
      renderCanvasAt(null);
    }
  }

  function dispatch(event: AppEvent): void {
    const prevPlaybackKind = state.playback.kind;
    const prevSettings = state.settings;
    state = reduceAppState(state, event);
    if (state.settings !== prevSettings) {
      saveStoredSettings(state.settings);
    }
    if (event.type === "STEP" || event.type === "SEEK" || event.type === "SET_SCRIPT") {
      cueStartedAt = performance.now();
    }
    syncPlaybackLoop(prevPlaybackKind);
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

  sampleSelect.addEventListener("change", () => {
    const preset = SAMPLE_PRESETS.find((item) => item.id === sampleSelect.value);
    if (preset) {
      dispatch({ type: "SET_SCRIPT", script: preset.text });
    }
  });

  playBtn.addEventListener("click", () => dispatch({ type: "TOGGLE_PLAY" }));
  prevBtn.addEventListener("click", () => dispatch({ type: "STEP", delta: -1 }));
  nextBtn.addEventListener("click", () => dispatch({ type: "STEP", delta: 1 }));
  scrubber.addEventListener("input", () => {
    dispatch({ type: "SEEK", cueIndex: Number(scrubber.value) });
  });

  wpmRange.addEventListener("input", () => {
    dispatch({ type: "UPDATE_SETTINGS", patch: { wpm: Number(wpmRange.value) } });
  });

  for (const radio of unitInputs) {
    radio.addEventListener("change", () => {
      if (radio.checked && (radio.value === "word" || radio.value === "phrase")) {
        dispatch({
          type: "UPDATE_SETTINGS",
          patch: { unitMode: radio.value as UnitMode },
        });
      }
    });
  }

  for (const radio of cadenceInputs) {
    radio.addEventListener("change", () => {
      if (radio.checked && (radio.value === "natural" || radio.value === "uniform")) {
        dispatch({
          type: "UPDATE_SETTINGS",
          patch: { cadenceMode: radio.value as CadenceMode },
        });
      }
    });
  }

  motionSelect.addEventListener("change", () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: { motionMode: motionSelect.value as MotionMode },
    });
  });

  resetCadenceBtn.addEventListener("click", () => {
    dispatch({ type: "RESET_CADENCE_CONFIG" });
  });

  copyCadenceBtn.addEventListener("click", async () => {
    const c = state.settings.cadenceConfig;
    const summary =
      `wpm=${state.settings.wpm}, ` +
      `longWordBoost=${c.longWordBoost.toFixed(2)}, ` +
      `clauseHold=${c.clauseHold.toFixed(2)}, ` +
      `clauseGap=${c.clauseGap.toFixed(2)}, ` +
      `sentenceHold=${c.sentenceHold.toFixed(2)}, ` +
      `sentenceGap=${c.sentenceGap.toFixed(2)}, ` +
      `paragraphGap=${c.paragraphGap.toFixed(2)}`;
    try {
      await navigator.clipboard.writeText(summary);
      copyCadenceBtn.textContent = "Copied";
      window.setTimeout(() => {
        copyCadenceBtn.textContent = "Copy values";
      }, 1500);
    } catch {
      copyCadenceBtn.textContent = summary;
    }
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
      customFontBuffer = loaded.buffer;
      state = reduceAppState(state, {
        type: "UPDATE_SETTINGS",
        patch: {
          fontId: "custom",
          customFontFamily: loaded.family,
          customFontLabel: loaded.label,
        },
      });
      saveStoredSettings(state.settings);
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

  editorialToggle.addEventListener("change", () => {
    dispatch({
      type: "UPDATE_SETTINGS",
      patch: { editorialStyling: editorialToggle.checked },
    });
  });

  progressToggle.addEventListener("change", () => {
    dispatch({ type: "UPDATE_SETTINGS", patch: { progressBar: progressToggle.checked } });
  });

  statusCancel.addEventListener("click", () => {
    activeExportAbort?.abort();
  });

  exportBtn.addEventListener("click", async () => {
    if (state.exportState.kind === "encoding" || state.cues.length === 0) {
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

    const controller = new AbortController();
    activeExportAbort = controller;
    dispatch({ type: "EXPORT_START", format, totalCues: cues.length });

    try {
      let fontPayload: FontPayload | null = null;
      if (settings.fontId === "sample") {
        const buf = sampleFontBuffer ?? (await ensureSampleFontLoaded());
        if (buf) {
          sampleFontBuffer = buf;
          fontPayload = { family: "Text2VidSample", buffer: buf };
        }
      } else if (settings.fontId === "custom" && settings.customFontFamily && customFontBuffer) {
        fontPayload = { family: settings.customFontFamily, buffer: customFontBuffer };
      }

      const result = await runExport(
        format,
        cues,
        size,
        settings,
        (completedCues) => {
          dispatch({ type: "EXPORT_PROGRESS", completedCues });
        },
        fontPayload,
        controller.signal,
      );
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
      if (err instanceof DOMException && err.name === "AbortError") {
        dispatch({ type: "EXPORT_RESET" });
      } else {
        const message = err instanceof Error ? err.message : "Export failed.";
        dispatch({ type: "EXPORT_ERROR", format, message });
      }
    } finally {
      if (activeExportAbort === controller) {
        activeExportAbort = null;
      }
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

  attachSmoothDisclosure(cadenceTuning);
  populateFontSelect();
  render();

  void ensureSampleFontLoaded().then((buffer) => {
    sampleFontBuffer = buffer;
    render();
  });

  void document.fonts.ready.then(() => {
    render();
  });
}

const appRoot = document.getElementById("app");
if (appRoot) {
  mountApp(appRoot);
}
