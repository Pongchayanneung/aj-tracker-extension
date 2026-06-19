// Service-worker entry: boot the flush alarm, wire chrome listeners + keyboard
// commands, and route messages from content scripts and the UI. The heavy
// lifting lives in focused modules: ingest, flush, session, offscreen, badge.

import type { RuntimeEventMessage, RuntimeMessage } from "./types";
import { getSession, setSession } from "./storage";
import { record, maybePostTabcaptureSlide } from "./ingest";
import { flush } from "./flush";
import {
  openRecorder,
  sendTestMarker,
  startSession,
  stopSession,
  togglePause,
} from "./session";
import { offscreenExists, startTabCapture, stopTabCapture } from "./offscreen";

const FLUSH_ALARM = "flush";

// -----------------------------------------------------------------------------
// Boot
// -----------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 2 / 60 });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 2 / 60 });
});

// Some service-worker wakeups won't hit onInstalled/onStartup — ensure alarm.
chrome.alarms.get(FLUSH_ALARM).then((a) => {
  if (!a) chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 2 / 60 });
});

// -----------------------------------------------------------------------------
// Tab / window / navigation listeners
// -----------------------------------------------------------------------------

chrome.tabs.onActivated.addListener(async (info) => {
  try {
    const tab = await chrome.tabs.get(info.tabId);
    await record("tab_switch", {
      tabId: info.tabId,
      windowId: info.windowId,
      url: tab.url ?? null,
      title: tab.title ?? null,
    });
  } catch {
    await record("tab_switch", { tabId: info.tabId, windowId: info.windowId });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  void record("url_change", {
    tabId,
    url: changeInfo.url,
    title: tab.title ?? null,
  });
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    void record("window_blur", {});
  } else {
    void record("window_focus", { windowId });
  }
});

// If the recorder tab is closed, keep logging from other tabs but clear the
// stored recorderTabId so the popup's "Open recorder tab" can reopen.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const session = await getSession();
  if (session.sessionId && session.recorderTabId === tabId) {
    await setSession({ recorderTabId: null });
  }
});

// -----------------------------------------------------------------------------
// Commands (keyboard shortcuts)
// -----------------------------------------------------------------------------

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "slide_next") {
    await record("slide_change", { source: "manual", direction: "next" });
  } else if (command === "slide_back") {
    await record("slide_change", { source: "manual", direction: "back" });
  } else if (command === "marker") {
    await record("marker", { source: "shortcut" });
  }
});

// -----------------------------------------------------------------------------
// Messages from content scripts + UI
// -----------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  (async () => {
    if (msg && msg.type === "event") {
      const ev = msg as RuntimeEventMessage;
      await record(ev.eventType, ev.payload);
      await maybePostTabcaptureSlide(ev);
      sendResponse({ type: "ack", ok: true });
      return;
    }
    if (msg && msg.type === "test-connection") {
      const result = await sendTestMarker();
      sendResponse({ type: "ack", ok: result.ok, error: result.error });
      return;
    }
    if (msg && msg.type === "start_session") {
      const result = await startSession();
      sendResponse(result);
      return;
    }
    if (msg && msg.type === "stop_session") {
      const result = await stopSession();
      sendResponse(result);
      return;
    }
    if (msg && msg.type === "toggle_pause") {
      const result = await togglePause();
      sendResponse(result);
      return;
    }
    if (msg && msg.type === "open_recorder") {
      const result = await openRecorder();
      sendResponse(result);
      return;
    }
    if (msg && msg.type === "start_tab_capture") {
      const result = await startTabCapture(msg.streamId);
      sendResponse(result);
      return;
    }
    if (msg && msg.type === "stop_tab_capture") {
      await stopTabCapture();
      sendResponse({ type: "ack", ok: true });
      return;
    }
    if (msg && msg.type === "capture_status") {
      const capturing = await offscreenExists();
      sendResponse({ ok: true, capturing });
      return;
    }
    sendResponse({ type: "ack", ok: false, error: "unknown message" });
  })();
  return true; // keep channel open for async sendResponse
});

// -----------------------------------------------------------------------------
// Flush loop
// -----------------------------------------------------------------------------

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== FLUSH_ALARM) return;
  await flush();
});
