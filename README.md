# AJ Slide Tracker (Chrome extension)

A Chrome MV3 extension that records a presenter's **microphone audio** and
**slide changes** during a live talk and streams them to a self-hosted backend.
It's a thin client: all storage, transcription, and export run on the host's
machine, not here.

This repo is the **extension only**. The backend (Next.js API + MinIO + Whisper
worker) is separate and private.

## Install (quick)

```bash
npm install
npm run build
```

Then in Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** →
select the `dist/` folder.

Open the extension's **Options** and set:

- **API base** — the host's URL (e.g. `https://xxx.trycloudflare.com`)
- **Admin token** — provided by the host
- **Enable microphone** → Allow (must show `✓ granted`)

Click the icon → **Start** to record, **Stop** when done.

> Using Claude Code? Just point it at this repo — see [CLAUDE.md](./CLAUDE.md)
> for the step-by-step install runbook.

## What it captures

- Microphone audio (15s Opus chunks) via an offscreen document — no extra tab.
- Slide changes: Canva (editor + fullscreen present), Google Slides, and any
  tab via tab-capture frame fingerprinting.
- Activity markers: YouTube play/pause/seek, tab/window focus, manual hotkeys.

## Permissions

`tabCapture`, `offscreen`, microphone, and host access to the configured API.
All data goes only to the API base you set in Options; settings live in
`chrome.storage.local` on your machine.

## Build scripts

| Command | What |
|---------|------|
| `npm run dev` | Vite dev build (watch) |
| `npm run build` | Production build to `dist/` |
| `npm run package` | Build + zip `dist/` |

Built with Vite + `@crxjs/vite-plugin`.
