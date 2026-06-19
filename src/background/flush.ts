// Flush loop. Drains the queued activity events to the backend on the flush
// alarm, with exponential backoff on failure and badge feedback on auth errors.

import { drain, requeueFront, size } from "./queue";
import { getActiveSession, getSettings, patchStatus } from "./storage";
import { postEvents } from "./api";
import { applyBadgeForSession } from "./badge";

const MAX_BATCH = 500;
const MAX_BACKOFF_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;

let backoffMs = 0;
let nextFlushNotBefore = 0;

export async function flush(): Promise<void> {
  if (size() === 0) return;
  const now = Date.now();
  if (now < nextFlushNotBefore) return;

  const settings = await getSettings();
  const session = await getActiveSession();
  if (!session || session.paused) return;

  const batch = drain(MAX_BATCH);
  if (batch.length === 0) return;

  const res = await postEvents(settings.apiBase, session, batch);

  if (res.ok) {
    backoffMs = 0;
    nextFlushNotBefore = 0;
    await patchStatus({ authError: false, lastFlushError: undefined });
    await applyBadgeForSession(true, session.paused, false);
    return;
  }

  // Requeue and back off.
  requeueFront(batch);
  backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs ? backoffMs * 2 : BASE_BACKOFF_MS);
  nextFlushNotBefore = Date.now() + backoffMs;
  await patchStatus({ authError: res.authError, lastFlushError: res.error });
  await applyBadgeForSession(true, session.paused, res.authError);
}
