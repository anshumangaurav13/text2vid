# text2vid

Browser-based TypeScript app that turns prose into kinetic typography video (`.mp4`) or animated `.gif` with live canvas preview and natural reading cadence.

## Features

- **Linguistic tokenization & natural cadence:** Splits inline em-dashes (`—`), en-dashes (`–`), double hyphens (`--`), ellipses (`...`, `…`), long hyphenated compounds, and alphabetic slashes; weights durations by word length, clause/sentence punctuation, and paragraph breaks (`60–900 WPM`).
- **Editorial punctuation & quotation rendering:** Tracks quotation blocks (`“...”`, `"..."`, `‘...’`) without tripping on apostrophes, renders a steady accent quote bar, italicizes parenthetical asides `(...)`, de-emphasizes outer punctuation, and aligns on the Optimal Recognition Point (ORP).
- **Live `<canvas>` preview:** Play/Pause, step navigation, timeline scrubber, progress bar toggle, and keyboard shortcuts (`Space`, `ArrowLeft`, `ArrowRight`).
- **Client-side exports:** **GIF** (`gifenc` with per-cue variable delays) and **MP4** (`WebCodecs` H.264 + `mp4-muxer` at 30 fps CFR).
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
