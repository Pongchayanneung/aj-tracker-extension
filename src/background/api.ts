import type { OutboundEvent, Settings, SessionState } from "./types";

export interface PostResult {
  ok: boolean;
  status: number;
  authError: boolean;
  error?: string;
}

function trimTrailingSlash(s: string): string {
  return s.endsWith("/") ? s.slice(0, -1) : s;
}

async function safeBody(res: Response): Promise<string> {
  try {
    const t = await res.text();
    return t.slice(0, 200);
  } catch {
    return "";
  }
}

export async function postEvents(
  apiBase: string,
  session: Pick<SessionState, "sessionId" | "recorderToken">,
  events: OutboundEvent[],
): Promise<PostResult> {
  if (!apiBase || !session.sessionId) {
    return { ok: false, status: 0, authError: false, error: "missing settings" };
  }
  const url = `${trimTrailingSlash(apiBase)}/api/sessions/${encodeURIComponent(session.sessionId)}/chrome-events`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Share-Token": session.recorderToken,
      },
      body: JSON.stringify({ events }),
    });
    return {
      ok: res.ok,
      status: res.status,
      authError: res.status === 401 || res.status === 403,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      authError: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface SlideEventInput {
  page: number;
  msOffset: number;
  clientTs: string;
  source: "tabcapture";
}

// Post slide events to the recorder's slide_events table so visual tab-capture
// boundaries feed the per-slide segment join (timeline narration), not only the
// chrome-events activity lane.
export async function postSlideEvents(
  apiBase: string,
  session: Pick<SessionState, "sessionId" | "recorderToken">,
  events: SlideEventInput[],
): Promise<PostResult> {
  if (!apiBase || !session.sessionId) {
    return { ok: false, status: 0, authError: false, error: "missing settings" };
  }
  const url = `${trimTrailingSlash(apiBase)}/api/sessions/${encodeURIComponent(session.sessionId)}/slide-events`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Share-Token": session.recorderToken,
      },
      body: JSON.stringify({ events }),
    });
    return {
      ok: res.ok,
      status: res.status,
      authError: res.status === 401 || res.status === 403,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      authError: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

interface AdminCreateSessionResponse {
  id: string;
}

export async function adminCreateSession(
  apiBase: string,
  adminToken: string,
  title: string,
  pageCount: number,
): Promise<AdminCreateSessionResponse> {
  const url = `${trimTrailingSlash(apiBase)}/api/admin/sessions`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-admin-token": adminToken,
    },
    body: JSON.stringify({ title, pageCount }),
  });
  if (!res.ok) {
    throw new Error(`admin: ${res.status} ${await safeBody(res)}`);
  }
  const body = (await res.json()) as { id?: string; data?: { id?: string } };
  const id = body?.id ?? body?.data?.id;
  if (!id || typeof id !== "string") {
    throw new Error("admin: response missing session id");
  }
  return { id };
}

interface AdminMintTokensResponse {
  recorderToken: string;
  recorderUrl: string;
  viewerUrl: string;
}

export async function adminMintTokens(
  apiBase: string,
  adminToken: string,
  sessionId: string,
): Promise<AdminMintTokensResponse> {
  const url = `${trimTrailingSlash(apiBase)}/api/admin/sessions/${encodeURIComponent(sessionId)}/tokens`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-admin-token": adminToken,
    },
  });
  if (!res.ok) {
    throw new Error(`admin: ${res.status} ${await safeBody(res)}`);
  }
  const body = (await res.json()) as {
    data?: {
      recorder?: { token?: string };
      viewer?: { token?: string };
      recorderUrl?: string;
      viewerUrl?: string;
    };
  };
  const recorderToken = body?.data?.recorder?.token;
  const recorderUrl = body?.data?.recorderUrl;
  const viewerUrl = body?.data?.viewerUrl;
  if (!recorderToken || !recorderUrl) {
    throw new Error("admin: tokens response missing recorder.token or recorderUrl");
  }
  return {
    recorderToken,
    recorderUrl,
    viewerUrl: viewerUrl ?? "",
  };
}

export interface AdminPingResult {
  ok: boolean;
  status: number;
  count: number | null;
  error?: string;
}

export async function adminPing(
  apiBase: string,
  adminToken: string,
  timeoutMs: number,
): Promise<AdminPingResult> {
  const url = `${trimTrailingSlash(apiBase)}/api/admin/sessions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "x-admin-token": adminToken },
      signal: controller.signal,
    });
    let count: number | null = null;
    try {
      const body = (await res.json()) as { data?: unknown; total?: unknown };
      if (Array.isArray(body)) count = body.length;
      else if (Array.isArray(body?.data)) count = (body.data as unknown[]).length;
      else if (typeof body?.total === "number") count = body.total;
    } catch {
      /* ignore body parse failures */
    }
    return {
      ok: res.ok,
      status: res.status,
      count,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      count: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

// Re-export for tree-shaking sanity in environments that strip unused exports.
export type { Settings };
