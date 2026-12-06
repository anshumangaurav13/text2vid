# text2vid

Browser-based TypeScript app that turns text and Markdown into kinetic typography video (`.mp4`) or animated `.gif` with live canvas preview and natural reading cadence.

**Live app:** https://anshumangaurav13.github.io/text2vid/

## Features

- **Markdown headings & emphasis:** `#`–`###` headings render as dedicated title cards, `> ` blockquotes render with a left accent bar, and `*italic*`, `**bold**`, `***bold italic***`, and `[label](url)` links follow standard Markdown rules.
- **Kinetic & continuous stream motion:** Choose **Settle up**, **Right → Left**, **Bottom → Top**, **Stream R → L** (continuous ticker where paragraph breaks shift upward), **Stream B → T** (continuous scroll where paragraph breaks shift leftward), **Elastic pop**, **Arc swing**, or **Instant** (respecting `prefers-reduced-motion`).
- **Word & phrase grouping:** Switch between single-word RSVP and smart `Phrase` chunking (groups short adjacent words without crossing punctuation or bold emphasis).
- **Linguistic tokenization & natural cadence:** Splits inline em-dashes (`—`), en-dashes (`–`), double hyphens (`--`), ellipses (`...`, `…`), long hyphenated compounds, and alphabetic slashes; weights durations (`60–900 WPM`, with tunable cadence multipliers).
- **Off-main-thread exports & saved settings:** Runs GIF (`gifenc`) and MP4 (`WebCodecs` H.264 + `mp4-muxer`) encoding inside an `OffscreenCanvas` Web Worker when supported, and persists preferences in `localStorage`.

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
