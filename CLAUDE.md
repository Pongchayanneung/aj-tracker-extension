# AJ Slide Tracker — install runbook (for Claude Code)

You are helping a user (AJ) install this Chrome extension. It records AJ's live
presentations — microphone audio + slide changes — and sends them to a backend
that someone else (the host) runs. AJ only needs this extension.

Do these steps for AJ. Stop and tell AJ what to click when a step needs a human.

## 1. Build the extension

```bash
npm install
npm run build
```

This produces a `dist/` folder. That folder is the unpacked extension.

If `npm run build` fails, run `npm install` again and retry once; report the
error if it still fails.

## 2. Tell AJ to load it into Chrome (human step)

Tell AJ, in order:

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the **`dist`** folder inside this project
   (full path: print `dist`'s absolute path so AJ can paste it).
5. The "AJ Slide Tracker" extension should appear.

## 3. Tell AJ to configure it (human step)

The host gives AJ two values each session: an **API base** URL
(`https://something.trycloudflare.com`) and an **Admin token**.

Tell AJ:

1. Click the extension's **⋯ → Options** (or right-click the icon → Options).
2. Paste the **API base** and **Admin token**. Click **Save**.
3. Click **Enable microphone** → **Allow**. It must read **`✓ granted`**.

> The API base changes every session (the host's tunnel URL is random). AJ
> updates it in Options before each recording. The admin token rarely changes.

## 4. How AJ records (explain, don't do)

1. Click the extension icon → **Start**. A session is created on the host.
2. Present normally (Canva, PowerPoint, anything). On a Canva or Google Slides
   tab, open the popup once so it captures slide changes.
3. Click **Stop** when finished.

That's it. Audio and slide changes stream to the host's machine. AJ does nothing
else; the host exports the data afterward.

## Notes

- This extension stores its settings only in `chrome.storage.local` on AJ's
  machine. It sends data only to the API base AJ configures.
- It requests microphone, tab capture, and offscreen permissions to record audio
  and detect slide changes. That is expected.
- Do not commit a `dist/` or `node_modules/` folder; they are gitignored.
