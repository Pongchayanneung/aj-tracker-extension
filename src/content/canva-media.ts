// Canva media tracking — detects <audio>/<video> playback inside a Canva
// design (background music, embedded video clips, slide audio) and reports
// play / pause / ended / seeked as `marker` events.
//
// Canva injects and recycles media elements as slides change, so we bind via a
// MutationObserver and keep a WeakSet of already-bound elements to stay
// idempotent. Emitted as `marker` (kind: "canva-audio-*") to avoid widening the
// shared EventType union; the backend stores arbitrary marker payloads.

import type { EventType } from "../background/types";

type Payload = Record<string, unknown>;
type SendFn = (eventType: EventType, payload?: Payload) => void;

type MediaEl = HTMLMediaElement;

const MEDIA_SELECTOR = "audio, video";

// Short basename for a media src so the marker is readable without leaking long
// signed blob URLs.
function mediaLabel(el: MediaEl): string | null {
  const raw = el.currentSrc || el.src || "";
  if (!raw) return null;
  try {
    const u = new URL(raw, window.location.href);
    const last = u.pathname.split("/").filter(Boolean).pop();
    return last || u.hostname;
  } catch {
    return raw.slice(0, 64);
  }
}

function mediaPayload(el: MediaEl, kind: string): Payload {
  return {
    kind,
    media: el.tagName.toLowerCase(), // "audio" | "video"
    label: mediaLabel(el),
    currentTime: Number.isFinite(el.currentTime) ? el.currentTime : null,
    duration: Number.isFinite(el.duration) ? el.duration : null,
    muted: el.muted,
    volume: el.volume,
    url: window.location.href,
  };
}

export function initCanvaMediaTracking(send: SendFn): void {
  const bound = new WeakSet<MediaEl>();

  function bind(el: MediaEl): void {
    if (bound.has(el)) return;
    bound.add(el);

    el.addEventListener("play", () =>
      send("marker", mediaPayload(el, "canva-audio-play")),
    );
    el.addEventListener("pause", () => {
      // Canva fires `pause` right before `ended`; let `ended` win so we don't
      // emit a redundant pause at the tail of a clip.
      if (el.ended) return;
      send("marker", mediaPayload(el, "canva-audio-pause"));
    });
    el.addEventListener("ended", () =>
      send("marker", mediaPayload(el, "canva-audio-ended")),
    );
    el.addEventListener("seeked", () =>
      send("marker", mediaPayload(el, "canva-audio-seek")),
    );

    // Element may already be playing when we bind (slide shown before observer
    // attached).
    if (!el.paused && !el.ended && el.currentTime > 0) {
      send("marker", mediaPayload(el, "canva-audio-play"));
    }
  }

  function scan(root: ParentNode = document): void {
    root.querySelectorAll<MediaEl>(MEDIA_SELECTOR).forEach(bind);
  }

  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of Array.from(m.addedNodes)) {
        if (!(node instanceof Element)) continue;
        if (node.matches(MEDIA_SELECTOR)) bind(node as MediaEl);
        else scan(node);
      }
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });

  scan();
}
