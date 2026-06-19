import { getSettings, getSession, getStatus } from "../background/storage";
import type { SessionState, Settings, RuntimeStatus } from "../background/types";

const titleEl = document.getElementById("title") as HTMLHeadingElement;
const subtitleEl = document.getElementById("subtitle") as HTMLParagraphElement;
const statsEl = document.getElementById("stats") as HTMLElement;
const elapsedEl = document.getElementById("elapsed") as HTMLSpanElement;
const eventsEl = document.getElementById("events") as HTMLSpanElement;
const primaryBtn = document.getElementById("primary") as HTMLButtonElement;
const primaryLabel = document.getElementById("primary-label") as HTMLSpanElement;
const secondaryRow = document.getElementById("secondary") as HTMLElement;
const openRecorderBtn = document.getElementById("open-recorder") as HTMLButtonElement;
const pauseBtn = document.getElementById("pause") as HTMLButtonElement;
const captureBoxEl = document.getElementById("capture-box") as HTMLDivElement;
const captureStatusEl = document.getElementById("capture-status") as HTMLSpanElement;
const captureRetryBtn = document.getElementById("capture-retry") as HTMLButtonElement;
const optionsBtn = document.getElementById("options") as HTMLButtonElement;
const sessionsBtn = document.getElementById("sessions") as HTMLButtonElement;
const lastEventEl = document.getElementById("last-event") as HTMLSpanElement;
const toastEl = document.getElementById("toast") as HTMLDivElement;
const emptyStateBtn = document.getElementById(
  "empty-state-options",
) as HTMLButtonElement;

type Mode = "start" | "stop";
let mode: Mode = "start";
let toastTimer: number | null = null;

function fmtAgo(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 1000) return "just now";
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

function fmtElapsed(startedAt: number): string {
  const diff = Math.max(0, Date.now() - startedAt);
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number): string => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function showToast(message: string, kind: "error" | "ok" = "error"): void {
  toastEl.hidden = false;
  toastEl.textContent = message;
  toastEl.className = `toast toast-${kind}`;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 4000);
}

function render(
  settings: Settings,
  session: SessionState,
  status: RuntimeStatus,
): void {
  const active = session.sessionId !== "";
  mode = active ? "stop" : "start";

  if (!active) {
    const unconfigured = !settings.apiBase || !settings.adminToken;
    titleEl.textContent = "Ready to record";
    primaryLabel.textContent = "● Start session";
    primaryBtn.className = "btn btn-primary";
    statsEl.hidden = true;
    secondaryRow.hidden = true;
    captureBoxEl.hidden = true;
    lastEventEl.textContent = "No events yet";
    if (unconfigured) {
      subtitleEl.textContent =
        "Configure the backend URL and admin token to start recording.";
      primaryBtn.hidden = true;
      primaryBtn.disabled = true;
      emptyStateBtn.hidden = false;
    } else {
      subtitleEl.textContent =
        "Start logging — captures Canva slide changes, YouTube playback, and tab activity for this session.";
      primaryBtn.hidden = false;
      primaryBtn.disabled = false;
      emptyStateBtn.hidden = true;
    }
    return;
  }

  // Active session — hide empty-state link.
  emptyStateBtn.hidden = true;
  primaryBtn.hidden = false;

  titleEl.textContent = session.title || "Active session";
  if (status.authError) {
    subtitleEl.textContent = "Token rejected — check options";
  } else if (session.paused) {
    subtitleEl.textContent = "Paused — events not logged";
  } else {
    subtitleEl.textContent = "Logging events";
  }

  primaryLabel.textContent = "■ Stop session";
  primaryBtn.className = "btn btn-danger";
  primaryBtn.disabled = false;
  statsEl.hidden = false;
  secondaryRow.hidden = false;
  captureBoxEl.hidden = false;
  pauseBtn.textContent = session.paused ? "Resume" : "Pause";
  elapsedEl.textContent = fmtElapsed(session.sessionStartedAt);
  eventsEl.textContent = String(status.eventCount ?? 0);

  if (status.lastEventAt && status.lastEventType) {
    lastEventEl.textContent = `${status.lastEventType} · ${fmtAgo(status.lastEventAt)}`;
  } else {
    lastEventEl.textContent = "No events yet";
  }
}

async function refresh(): Promise<void> {
  const [settings, session, status] = await Promise.all([
    getSettings(),
    getSession(),
    getStatus(),
  ]);
  render(settings, session, status);
  if (!session.sessionId) {
    // No active session — reset capture state so the next session auto-starts.
    capturing = false;
    captureAttempted = false;
    return;
  }
  // Keep polling capture state until it's live; auto-starts once.
  if (!capturing) void syncCapture();
}

interface StartReply {
  ok: boolean;
  sessionId?: string;
  error?: string;
}

interface SimpleReply {
  ok: boolean;
  error?: string;
}

async function handlePrimary(): Promise<void> {
  primaryBtn.disabled = true;
  const original = primaryLabel.textContent;
  primaryLabel.textContent = mode === "start" ? "Starting…" : "Stopping…";
  try {
    if (mode === "start") {
      const reply = (await chrome.runtime.sendMessage({
        type: "start_session",
      })) as StartReply;
      if (!reply?.ok) {
        showToast(reply?.error ?? "Failed to start session");
      }
    } else {
      const reply = (await chrome.runtime.sendMessage({
        type: "stop_session",
      })) as SimpleReply;
      if (!reply?.ok) {
        showToast(reply?.error ?? "Failed to stop session");
      } else {
        showToast("Session stopped", "ok");
      }
    }
  } catch (err: unknown) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    primaryLabel.textContent = original;
    await refresh();
  }
}

primaryBtn.addEventListener("click", () => {
  void handlePrimary();
});

pauseBtn.addEventListener("click", async () => {
  pauseBtn.disabled = true;
  try {
    const reply = (await chrome.runtime.sendMessage({
      type: "toggle_pause",
    })) as SimpleReply;
    if (!reply?.ok) {
      showToast(reply?.error ?? "Toggle failed");
    }
  } catch (err: unknown) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    pauseBtn.disabled = false;
    await refresh();
  }
});

openRecorderBtn.addEventListener("click", async () => {
  openRecorderBtn.disabled = true;
  try {
    const reply = (await chrome.runtime.sendMessage({
      type: "open_recorder",
    })) as SimpleReply;
    if (!reply?.ok) showToast(reply?.error ?? "Could not open recorder");
  } catch (err: unknown) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    openRecorderBtn.disabled = false;
  }
});

// tabCapture.getMediaStreamId is callback-shaped across @types versions; wrap
// it so the popup's user gesture is what mints the stream id.
function getStreamId(targetTabId: number): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId }, (id) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(id);
    });
  });
}

function setCaptureStatus(text: string, kind: "on" | "off" | "error"): void {
  captureStatusEl.textContent = text;
  captureStatusEl.className = `capture-status capture-${kind}`;
}

let capturing = false;
let captureAttempted = false;

// Start visual slide capture of the active tab. Auto-runs once per popup open
// (the popup's open gesture authorizes getMediaStreamId); surfaces any failure
// inline instead of failing silently.
async function startCapture(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) {
      setCaptureStatus("Open a slide tab, then reopen this popup", "off");
      captureRetryBtn.hidden = false;
      return;
    }
    setCaptureStatus("Starting capture…", "off");
    const streamId = await getStreamId(tab.id);
    const reply = (await chrome.runtime.sendMessage({
      type: "start_tab_capture",
      streamId,
    })) as SimpleReply;
    if (!reply?.ok) {
      setCaptureStatus(`Capture error: ${reply?.error ?? "failed"}`, "error");
      captureRetryBtn.hidden = false;
      return;
    }
    capturing = true;
    const label = tab.title ? tab.title.slice(0, 28) : "active tab";
    setCaptureStatus(`● Capturing: ${label}`, "on");
    captureRetryBtn.hidden = true;
  } catch (err: unknown) {
    setCaptureStatus(`Capture error: ${err instanceof Error ? err.message : String(err)}`, "error");
    captureRetryBtn.hidden = false;
  }
}

// Reflect real capture state (offscreen doc alive) and auto-start once if idle.
async function syncCapture(): Promise<void> {
  try {
    const status = (await chrome.runtime.sendMessage({
      type: "capture_status",
    })) as { ok: boolean; capturing?: boolean };
    if (status?.capturing) {
      capturing = true;
      setCaptureStatus("● Capturing this tab", "on");
      captureRetryBtn.hidden = true;
      return;
    }
    capturing = false;
    if (!captureAttempted) {
      captureAttempted = true;
      await startCapture();
    }
  } catch {
    /* SW asleep — leave status as-is */
  }
}

captureRetryBtn.addEventListener("click", () => {
  void startCapture();
});

optionsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

emptyStateBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

sessionsBtn.addEventListener("click", async () => {
  const s = await getSettings();
  if (!s.apiBase) return;
  const base = s.apiBase.replace(/\/$/, "");
  chrome.tabs.create({ url: `${base}/admin/sessions` });
});

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") void refresh();
});

// Tick four times per second so elapsed + "Xs ago" feel live without churn.
window.setInterval(refresh, 250);
void refresh();
