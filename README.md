# text2vid

Browser-based TypeScript app that turns text into word-by-word kinetic video (`.mp4`) or animated `.gif` with live canvas preview.

## Features

- Live `<canvas>` preview with Play/Pause, step navigation, timeline scrubber, and keyboard shortcuts (`Space`, `ArrowLeft`, `ArrowRight`)
- Client-side **GIF** export (`gifenc`) and **MP4** export (`WebCodecs` + `mp4-muxer`)
- Optional ORP focal-letter highlighting and punctuation/newline pauses
- Frame size presets (`600 × 150`, `1280 × 720`, `1080 × 1080`, `720 × 1280`), palette presets + custom colors, `.txt` drag-and-drop, and custom `.ttf`/`.otf`/`.woff2` font loading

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
