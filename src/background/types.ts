// Shared event types for the AJ Slide Tracker extension.
// Mirrors the body shape accepted by:
//   POST {apiBase}/api/sessions/{sessionId}/chrome-events
// Header: X-Share-Token: <recorderToken>
// Body:   { events: OutboundEvent[] }

export type EventType =
  | "yt_play"
  | "yt_pause"
  | "yt_seek"
  | "yt_meta"
  | "yt_ratechange"
  | "yt_ended"
  | "tab_switch"
  | "url_change"
  | "window_focus"
  | "window_blur"
  | "slide_change"
  | "marker";

export interface OutboundEvent {
  eventType: EventType;
  payload?: Record<string, unknown>;
  msOffset: number;
  clientTs: string;
}

// Internal wire format from content scripts → background.
export interface RuntimeEventMessage {
  type: "event";
  eventType: EventType;
  payload?: Record<string, unknown>;
}

export interface RuntimeAckMessage {
  type: "ack";
  ok: boolean;
  error?: string;
}

export interface RuntimeTestMessage {
  type: "test-connection";
}

export interface RuntimeStartSessionMessage {
  type: "start_session";
}

export interface RuntimeStopSessionMessage {
  type: "stop_session";
}

export interface RuntimeTogglePauseMessage {
  type: "toggle_pause";
}

export interface RuntimeOpenRecorderMessage {
  type: "open_recorder";
}

export interface RuntimeStartTabCaptureMessage {
  type: "start_tab_capture";
  streamId: string;
}

export interface RuntimeStopTabCaptureMessage {
  type: "stop_tab_capture";
}

export interface RuntimeCaptureStatusMessage {
  type: "capture_status";
}

export type RuntimeMessage =
  | RuntimeEventMessage
  | RuntimeTestMessage
  | RuntimeStartSessionMessage
  | RuntimeStopSessionMessage
  | RuntimeTogglePauseMessage
  | RuntimeOpenRecorderMessage
  | RuntimeStartTabCaptureMessage
  | RuntimeStopTabCaptureMessage
  | RuntimeCaptureStatusMessage;

// Persisted settings (admin connection details). Survives across sessions.
export interface Settings {
  apiBase: string;
  adminToken: string;
  openRecorderOnStart: boolean;
}

// Persisted active-session state. Empty when no session is running.
export interface SessionState {
  sessionId: string;
  recorderToken: string;
  sessionStartedAt: number; // epoch ms
  recorderTabId: number | null;
  title: string;
  paused: boolean;
}

export interface RuntimeStatus {
  lastEventType?: EventType;
  lastEventAt?: number; // epoch ms
  authError?: boolean;
  lastFlushError?: string;
  eventCount?: number;
}
