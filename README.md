# text2vid

Browser-based TypeScript app that turns prose into kinetic typography video (`.mp4`) or animated `.gif` with live canvas preview and natural reading cadence.

## Features

- **Kinetic typography motion:** Word entrances use ease-out deceleration (`Slow In & Out`), overshoot scale on emphasis (`!`/acronyms), lagging outer punctuation (`Secondary Action`), and smooth quote-bar scaling (`Kinetic` or `Instant` mode, respecting `prefers-reduced-motion`).
- **Linguistic tokenization & natural cadence:** Splits inline em-dashes (`—`), en-dashes (`–`), double hyphens (`--`), ellipses (`...`, `…`), long hyphenated compounds, and alphabetic slashes; weights durations by word length, clause/sentence punctuation, and paragraph breaks (`60–900 WPM`, with tunable cadence multipliers).
- **Editorial punctuation & quotation rendering:** Tracks quotation blocks (`“...”`, `"..."`, `‘...’`) without tripping on apostrophes, renders a steady accent quote bar, italicizes parenthetical asides `(...)`, de-emphasizes outer punctuation, and supports optional ORP focal highlighting.
- **Live `<canvas>` preview:** 60fps `requestAnimationFrame` preview with Play/Pause, step navigation, timeline scrubber, progress bar toggle, and keyboard shortcuts (`Space`, `ArrowLeft`, `ArrowRight`).
- **Client-side exports:** **GIF** (`gifenc` with kinetic entrance slices and per-cue delays) and **MP4** (`WebCodecs` H.264 + `mp4-muxer` at 30 fps CFR).
- **Customization:** Frame size presets (`600 × 150`, `1280 × 720`, `1080 × 1080`, `720 × 1280`), palette presets + custom colors, `.txt` drag-and-drop, and custom `.ttf`/`.otf`/`.woff2` font loading.

## Development

```bash
npm install
npm run dev
```

Run tests and production build:

```bash
npm test
npm run build
```

The original Python prototype is archived in [`old/`](old/).
