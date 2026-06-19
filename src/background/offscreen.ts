// Offscreen orchestration. The service worker has no DOM, so mic capture and
// tab-frame slide detection run in a shared offscreen document. The popup mints
// a tabCapture streamId (needs its user gesture) and hands it here; we ensure
// the offscreen doc exists and forward work to it.

import type { SessionState } from "./types";

const OFFSCREEN_URL = "src/offscreen/offscreen.html";

export async function offscreenExists(): Promise<boolean> {
  const contexts = (await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  })) as chrome.runtime.ExtensionContext[];
  return contexts.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await offscreenExists()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "Capture mic audio + sample tab frames for slide detection.",
  });
  // The document's module script may not have registered its message listener
  // by the time createDocument resolves; give it a beat before we message it.
  await new Promise((r) => setTimeout(r, 200));
}

export async function startTabCapture(
  streamId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ type: "offscreen_start", streamId });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function stopTabCapture(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: "offscreen_stop" });
  } catch {
    /* offscreen may be gone */
  }
}

// Mic capture lives in the offscreen document too (no recorder tab). Mic
// permission must be granted for the extension origin via the options page;
// otherwise the offscreen getUserMedia rejects and emits an audio-error marker.
export async function startOffscreenAudio(
  session: SessionState,
  apiBase: string,
): Promise<void> {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({
      type: "offscreen_audio_start",
      apiBase,
      sessionId: session.sessionId,
      token: session.recorderToken,
      sessionStartedAt: session.sessionStartedAt,
    });
  } catch {
    /* offscreen unavailable — audio simply won't record */
  }
}

export async function stopOffscreenAudio(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: "offscreen_audio_stop" });
  } catch {
    /* offscreen may be gone */
  }
}

// Close the shared offscreen document once both audio + video capture stopped.
export async function closeOffscreen(): Promise<void> {
  try {
    if (await offscreenExists()) await chrome.offscreen.closeDocument();
  } catch {
    /* already closed */
  }
}
