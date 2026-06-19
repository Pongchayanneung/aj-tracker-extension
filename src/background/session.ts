// Session orchestration: start/stop a tracker session, pause, open the recorder
// tab, and the options-page connection test. Mic capture and slide detection run
// in the offscreen document; this module wires their lifecycle to the session.

import type { OutboundEvent, SessionState } from "./types";
import {
  clearSession,
  getActiveSession,
  getSettings,
  patchStatus,
  resetStatus,
  setSession,
} from "./storage";
import { adminCreateSession, adminMintTokens, postEvents } from "./api";
import { applyBadgeForSession } from "./badge";
import {
  closeOffscreen,
  startOffscreenAudio,
  stopOffscreenAudio,
  stopTabCapture,
} from "./offscreen";
import { flush } from "./flush";

function formatSessionTitle(now: Date): string {
  const pad = (n: number): string => n.toString().padStart(2, "0");
  const y = now.getFullYear();
  const mo = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const h = pad(now.getHours());
  const mi = pad(now.getMinutes());
  return `Tracker session ${y}-${mo}-${d} ${h}:${mi}`;
}

function trimTrailingSlash(s: string): string {
  return s.endsWith("/") ? s.slice(0, -1) : s;
}

export interface StartResult {
  ok: boolean;
  sessionId?: string;
  error?: string;
}

export async function startSession(): Promise<StartResult> {
  const existing = await getActiveSession();
  if (existing) {
    return { ok: false, error: "session already active" };
  }
  const settings = await getSettings();
  if (!settings.adminToken) {
    return { ok: false, error: "set admin token in options" };
  }
  if (!settings.apiBase) {
    return { ok: false, error: "set api base in options" };
  }
  const title = formatSessionTitle(new Date());
  try {
    const { id } = await adminCreateSession(
      settings.apiBase,
      settings.adminToken,
      title,
      1,
    );
    const tokens = await adminMintTokens(settings.apiBase, settings.adminToken, id);
    let recorderTabId: number | null = null;
    if (settings.openRecorderOnStart) {
      // Audio-only mode: recorder captures mic without a PDF; slides come from
      // this extension's tab-capture. Opened in the background + pinned so it
      // doesn't steal focus from the deck — it just records quietly.
      const sep = tokens.recorderUrl.includes("?") ? "&" : "?";
      const recorderUrl = `${trimTrailingSlash(settings.apiBase)}${tokens.recorderUrl}${sep}audio=1`;
      const tab = await chrome.tabs.create({
        url: recorderUrl,
        active: false,
        pinned: true,
      });
      recorderTabId = tab.id ?? null;
    }
    const session: SessionState = {
      sessionId: id,
      recorderToken: tokens.recorderToken,
      sessionStartedAt: Date.now(),
      recorderTabId,
      title,
      paused: false,
    };
    await chrome.storage.local.set({ session });
    await resetStatus();
    await applyBadgeForSession(true, false);
    // Start mic capture in the offscreen document (no recorder tab).
    await startOffscreenAudio(session, settings.apiBase);
    return { ok: true, sessionId: id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

export async function stopSession(): Promise<{ ok: boolean; error?: string }> {
  const session = await getActiveSession();
  if (!session) {
    return { ok: false, error: "no active session" };
  }
  // Tear down offscreen capture (audio + tab video), then close the document.
  await stopOffscreenAudio();
  await stopTabCapture();
  await closeOffscreen();
  // Best-effort flush of any queued events.
  try {
    await flush();
  } catch {
    /* ignore */
  }
  if (session.recorderTabId !== null) {
    try {
      await chrome.tabs.remove(session.recorderTabId);
    } catch {
      /* tab may already be gone */
    }
  }
  await clearSession();
  await resetStatus();
  await applyBadgeForSession(false, false);
  return { ok: true };
}

export async function togglePause(): Promise<{
  ok: boolean;
  paused?: boolean;
  error?: string;
}> {
  const session = await getActiveSession();
  if (!session) {
    return { ok: false, error: "no active session" };
  }
  const next = !session.paused;
  await setSession({ paused: next });
  await applyBadgeForSession(true, next);
  return { ok: true, paused: next };
}

export async function openRecorder(): Promise<{ ok: boolean; error?: string }> {
  const session = await getActiveSession();
  if (!session) {
    return { ok: false, error: "no active session" };
  }
  const settings = await getSettings();
  // Try to refocus existing tab.
  if (session.recorderTabId !== null) {
    try {
      const existing = await chrome.tabs.get(session.recorderTabId);
      if (existing.id !== undefined) {
        await chrome.tabs.update(existing.id, { active: true });
        if (existing.windowId !== undefined) {
          await chrome.windows.update(existing.windowId, { focused: true });
        }
        return { ok: true };
      }
    } catch {
      /* tab gone — fall through to reopen */
    }
  }
  const recorderUrl = `${trimTrailingSlash(settings.apiBase)}/record/${encodeURIComponent(session.sessionId)}?t=${encodeURIComponent(session.recorderToken)}&audio=1`;
  const tab = await chrome.tabs.create({ url: recorderUrl, active: true });
  await setSession({ recorderTabId: tab.id ?? null });
  return { ok: true };
}

export async function sendTestMarker(): Promise<{ ok: boolean; error?: string }> {
  const session = await getActiveSession();
  const settings = await getSettings();
  if (!session) {
    return { ok: false, error: "no active session" };
  }
  if (!settings.apiBase) {
    return { ok: false, error: "api base not configured" };
  }
  const now = Date.now();
  const start = session.sessionStartedAt || now;
  const ev: OutboundEvent = {
    eventType: "marker",
    payload: { note: "options-test" },
    msOffset: Math.max(0, now - start),
    clientTs: new Date(now).toISOString(),
  };
  const res = await postEvents(settings.apiBase, session, [ev]);
  await patchStatus({
    authError: res.authError,
    lastFlushError: res.ok ? undefined : res.error,
  });
  await applyBadgeForSession(true, session.paused, res.authError);
  return { ok: res.ok, error: res.error };
}
