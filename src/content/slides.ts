// Google Slides content script — polls location.hash for the active slide id.
//
// URL shapes:
//   docs.google.com/presentation/d/{id}/edit#slide=id.gNNNNN
//   docs.google.com/presentation/d/{id}/preview#slide=id.gNNNNN
//   docs.google.com/presentation/d/{id}/present#slide=id.gNNNNN

import type { EventType } from "../background/types";

type Payload = Record<string, unknown>;

function send(eventType: EventType, payload?: Payload): void {
  try {
    chrome.runtime.sendMessage({ type: "event", eventType, payload });
  } catch {
    /* ignore */
  }
}

function extractSlideId(): string | null {
  const hash = window.location.hash || "";
  const m = hash.match(/slide=([A-Za-z0-9_.\-]+)/);
  return m ? m[1] : null;
}

let lastSlideId: string | null = extractSlideId();

function check(): void {
  const id = extractSlideId();
  if (!id) return;
  if (id === lastSlideId) return;
  lastSlideId = id;
  send("slide_change", {
    slideId: id,
    source: "google-slides",
    url: window.location.href,
  });
}

setInterval(check, 500);

// React to hashchange immediately too.
window.addEventListener("hashchange", check);

// Initial report after content is settled.
setTimeout(() => {
  if (lastSlideId) {
    send("slide_change", {
      slideId: lastSlideId,
      source: "google-slides",
      url: window.location.href,
      initial: true,
    });
  }
}, 1000);
