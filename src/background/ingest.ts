// Event ingest: queue chrome activity events for the flush loop, and mirror
// tab-capture slide changes into the recorder's slide_events table.

import type { EventType, OutboundEvent, RuntimeEventMessage } from "./types";
import { enqueue } from "./queue";
import {
  getActiveSession,
  getSession,
  getSettings,
  getStatus,
  patchStatus,
} from "./storage";
import { postSlideEvents } from "./api";

export async function record(
  eventType: EventType,
  payload?: Record<string, unknown>,
): Promise<void> {
  const session = await getSession();
  if (!session.sessionId || session.paused) return;
  const now = Date.now();
  const start = session.sessionStartedAt || now;
  const ev: OutboundEvent = {
    eventType,
    payload,
    msOffset: Math.max(0, now - start),
    clientTs: new Date(now).toISOString(),
  };
  enqueue(ev);
  const status = await getStatus();
  await patchStatus({
    lastEventType: eventType,
    lastEventAt: now,
    eventCount: (status.eventCount ?? 0) + 1,
  });
}

// Visual tab-capture slide changes also write to the recorder's slide_events
// table (page = detector seq) so they feed the per-slide segment join, not only
// the chrome-events activity lane. Posted immediately (slide changes are
// infrequent); the chrome-event still queues for the activity lane regardless.
export async function maybePostTabcaptureSlide(
  ev: RuntimeEventMessage,
): Promise<void> {
  const p = ev.payload;
  if (
    ev.eventType !== "slide_change" ||
    !p ||
    p.source !== "tabcapture" ||
    typeof p.seq !== "number"
  ) {
    return;
  }
  const session = await getActiveSession();
  if (!session || session.paused) return;
  const settings = await getSettings();
  if (!settings.apiBase) return;
  const now = Date.now();
  const start = session.sessionStartedAt || now;
  await postSlideEvents(settings.apiBase, session, [
    {
      page: p.seq,
      msOffset: Math.max(0, now - start),
      clientTs: new Date(now).toISOString(),
      source: "tabcapture",
    },
  ]);
}
