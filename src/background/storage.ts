import type { Settings, SessionState, RuntimeStatus } from "./types";

const SETTINGS_KEY = "settings";
const SESSION_KEY = "session";
const STATUS_KEY = "runtimeStatus";

const DEFAULT_SETTINGS: Settings = {
  apiBase: "http://localhost:3000",
  adminToken: "",
  // Default off: the extension now captures mic itself in an offscreen document
  // (no recorder tab). Flip on only if you want the separate PDF/mic recorder.
  openRecorderOnStart: false,
};

const EMPTY_SESSION: SessionState = {
  sessionId: "",
  recorderToken: "",
  sessionStartedAt: 0,
  recorderTabId: null,
  title: "",
  paused: false,
};

export async function getSettings(): Promise<Settings> {
  const raw = await chrome.storage.local.get(SETTINGS_KEY);
  const v = raw[SETTINGS_KEY] as Partial<Settings> | undefined;
  return {
    apiBase:
      typeof v?.apiBase === "string" && v.apiBase ? v.apiBase : DEFAULT_SETTINGS.apiBase,
    adminToken: typeof v?.adminToken === "string" ? v.adminToken : DEFAULT_SETTINGS.adminToken,
    openRecorderOnStart:
      typeof v?.openRecorderOnStart === "boolean"
        ? v.openRecorderOnStart
        : DEFAULT_SETTINGS.openRecorderOnStart,
  };
}

export async function setSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  const next: Settings = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
}

export async function getSession(): Promise<SessionState> {
  const raw = await chrome.storage.local.get(SESSION_KEY);
  const v = raw[SESSION_KEY] as Partial<SessionState> | undefined;
  if (!v || typeof v !== "object") return { ...EMPTY_SESSION };
  return {
    sessionId: typeof v.sessionId === "string" ? v.sessionId : EMPTY_SESSION.sessionId,
    recorderToken:
      typeof v.recorderToken === "string" ? v.recorderToken : EMPTY_SESSION.recorderToken,
    sessionStartedAt:
      typeof v.sessionStartedAt === "number" && v.sessionStartedAt > 0
        ? v.sessionStartedAt
        : EMPTY_SESSION.sessionStartedAt,
    recorderTabId:
      typeof v.recorderTabId === "number" ? v.recorderTabId : EMPTY_SESSION.recorderTabId,
    title: typeof v.title === "string" ? v.title : EMPTY_SESSION.title,
    paused: typeof v.paused === "boolean" ? v.paused : EMPTY_SESSION.paused,
  };
}

export async function setSession(patch: Partial<SessionState>): Promise<void> {
  const current = await getSession();
  const next: SessionState = { ...current, ...patch };
  await chrome.storage.local.set({ [SESSION_KEY]: next });
}

export async function clearSession(): Promise<void> {
  await chrome.storage.local.set({ [SESSION_KEY]: { ...EMPTY_SESSION } });
}

export async function getActiveSession(): Promise<SessionState | null> {
  const s = await getSession();
  return s.sessionId ? s : null;
}

export async function wipeAll(): Promise<void> {
  await chrome.storage.local.remove([SETTINGS_KEY, SESSION_KEY, STATUS_KEY]);
}

export async function getStatus(): Promise<RuntimeStatus> {
  const raw = await chrome.storage.local.get(STATUS_KEY);
  const v = raw[STATUS_KEY];
  return v && typeof v === "object" ? (v as RuntimeStatus) : {};
}

export async function patchStatus(patch: Partial<RuntimeStatus>): Promise<void> {
  const current = await getStatus();
  await chrome.storage.local.set({ [STATUS_KEY]: { ...current, ...patch } });
}

export async function resetStatus(): Promise<void> {
  await chrome.storage.local.set({ [STATUS_KEY]: {} });
}

export function onLocalChanged(cb: () => void): void {
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== "local") return;
    cb();
  });
}
