// Canva content script — tracks slide changes and presenter activity across
// the editor (/edit), presenter (/view), and Canva Live (/watch) URL patterns.
//
// Sends events to the background service worker via chrome.runtime.sendMessage.
// Idempotent re-init guard for Canva's SPA navigation.

import type { EventType } from "../background/types";
import { initCanvaMediaTracking } from "./canva-media";

type Payload = Record<string, unknown>;

interface CanvaWindow extends Window {
  __aj_canva_loaded?: boolean;
}

const W = window as CanvaWindow;
if (W.__aj_canva_loaded) {
  // Already bound on this page — Canva sometimes re-runs content scripts on
  // SPA route changes. Skip re-binding to avoid duplicate listeners.
} else {
  W.__aj_canva_loaded = true;
  void initCanvaTracker();
}

function send(eventType: EventType, payload?: Payload): void {
  try {
    void chrome.runtime.sendMessage({ type: "event", eventType, payload });
  } catch {
    /* ignore — service worker may be asleep, event is dropped */
  }
}

interface CanvaUrlInfo {
  mode: "editor" | "presenter" | "watch" | "other";
  designId: string | null;
  page: number | null;
}

function parseCanvaUrl(href: string): CanvaUrlInfo {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { mode: "other", designId: null, page: null };
  }
  const path = url.pathname;
  // Path: /design/{designId}/{token}/(edit|view|watch|play)
  const m = path.match(/^\/design\/([^/]+)\/[^/]+\/(edit|view|watch|play|present)/);
  const designId = m ? m[1] : null;
  const segment = m ? m[2] : null;
  let mode: CanvaUrlInfo["mode"] = "other";
  if (segment === "edit") mode = "editor";
  else if (segment === "view" || segment === "play" || segment === "present")
    mode = "presenter";
  else if (segment === "watch") mode = "watch";

  // Page hints from query and hash.
  const qp = url.searchParams.get("page");
  let page: number | null = null;
  if (qp && /^\d+$/.test(qp)) page = Number(qp);
  if (page === null) {
    const hash = url.hash || "";
    const slideMatch = hash.match(/(?:slide|page)[=-](\d+)/i);
    if (slideMatch) page = Number(slideMatch[1]);
    else {
      const bare = hash.match(/^#(\d+)$/);
      if (bare) page = Number(bare[1]);
    }
  }
  return { mode, designId, page };
}

interface SlideOfTotal {
  page: number;
  total: number | null;
}

// Parse "Slide 3 of 12" or "Page 3 of 12" or "3 / 12" variants out of any text.
function parseSlideOfTotal(text: string | null | undefined): SlideOfTotal | null {
  if (!text) return null;
  const trimmed = text.trim();
  // "Slide 3 of 12" / "Page 3 of 12"
  const ofMatch = trimmed.match(/(?:slide|page)\s+(\d+)\s*(?:of|\/)\s*(\d+)/i);
  if (ofMatch) {
    return { page: Number(ofMatch[1]), total: Number(ofMatch[2]) };
  }
  // "3 / 12" — only if it looks like a slide indicator (short string).
  if (trimmed.length <= 12) {
    const slashMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (slashMatch) {
      return { page: Number(slashMatch[1]), total: Number(slashMatch[2]) };
    }
  }
  return null;
}

const DOM_SELECTORS: readonly string[] = [
  '[aria-label*="Slide" i]',
  '[aria-label*="Page" i]',
  '[data-testid*="slide" i]',
  '[data-testid="presenter-current-slide"]',
  '[data-testid="current-page-indicator"]',
  '[role="slider"]',
];

function readDomPage(): SlideOfTotal | null {
  for (const sel of DOM_SELECTORS) {
    const nodes = document.querySelectorAll(sel);
    for (const node of Array.from(nodes)) {
      const aria = node.getAttribute("aria-label");
      const parsed = parseSlideOfTotal(aria) || parseSlideOfTotal(node.textContent);
      if (parsed) return parsed;
    }
  }
  return null;
}

async function initCanvaTracker(): Promise<void> {
  let lastUrl = window.location.href;
  let lastMode: CanvaUrlInfo["mode"] = parseCanvaUrl(lastUrl).mode;
  let lastReportedPage: number | null = null;
  let presenterStartFired = false;
  let inFullscreenPresent = false;

  function reportSlideChange(
    page: number,
    total: number | null,
    source:
      | "canva-button"
      | "canva-key"
      | "canva-url"
      | "canva-dom"
      | "canva-key-editor"
      | "canva-button-editor",
    direction?: "next" | "prev",
  ): void {
    if (
      page === lastReportedPage &&
      source !== "canva-button" &&
      source !== "canva-key" &&
      source !== "canva-key-editor" &&
      source !== "canva-button-editor"
    ) {
      return;
    }
    lastReportedPage = page;
    const payload: Payload = {
      page,
      source,
      url: window.location.href,
    };
    if (total !== null) payload.total = total;
    if (direction) payload.direction = direction;
    send("slide_change", payload);
  }

  function maybeFirePresenterStart(info: CanvaUrlInfo): void {
    if (info.mode !== "presenter") return;
    if (presenterStartFired) return;
    presenterStartFired = true;
    send("marker", {
      kind: "canva-presenter-start",
      url: window.location.href,
      designId: info.designId,
    });
  }

  function maybeFirePresenterEnd(): void {
    if (!presenterStartFired) return;
    presenterStartFired = false;
    send("marker", {
      kind: "canva-presenter-end",
      url: window.location.href,
    });
  }

  // Fullscreen "Present" detection. Canva's "Present full screen" enters the
  // Fullscreen API while the URL often stays on /edit, so URL/DOM mode parsing
  // alone misses it. Treat entering fullscreen on a Canva design as a presenter
  // start and exiting as a presenter end.
  function maybeFirePresenterStartFullscreen(): void {
    if (presenterStartFired) return;
    presenterStartFired = true;
    send("marker", {
      kind: "canva-present-fullscreen-start",
      url: window.location.href,
      designId: parseCanvaUrl(window.location.href).designId,
    });
  }

  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) {
      inFullscreenPresent = true;
      maybeFirePresenterStartFullscreen();
    } else {
      inFullscreenPresent = false;
      if (parseCanvaUrl(window.location.href).mode !== "presenter") {
        // Left fullscreen and the URL isn't a presenter route — presentation over.
        maybeFirePresenterEnd();
      }
    }
  });

  // Detect background music / embedded video playback inside the design.
  initCanvaMediaTracking(send);

  // Initial classification.
  const initialInfo = parseCanvaUrl(lastUrl);
  maybeFirePresenterStart(initialInfo);

  // URL polling — Canva uses pushState heavily; popstate alone is unreliable.
  setInterval(() => {
    const here = window.location.href;
    if (here !== lastUrl) {
      const prevMode = lastMode;
      lastUrl = here;
      const info = parseCanvaUrl(here);
      if (prevMode === "presenter" && info.mode !== "presenter") {
        maybeFirePresenterEnd();
      }
      if (info.mode === "presenter") {
        maybeFirePresenterStart(info);
      }
      lastMode = info.mode;
      if (info.page !== null) {
        reportSlideChange(info.page, null, "canva-url");
      }
    } else {
      // Same URL but the page hint inside hash/query might have moved.
      const info = parseCanvaUrl(here);
      if (info.page !== null && info.page !== lastReportedPage) {
        reportSlideChange(info.page, null, "canva-url");
      }
    }
  }, 400);

  // DOM observer fallback — parses "Slide N of M" from aria-labels and text.
  const obs = new MutationObserver(() => {
    const parsed = readDomPage();
    if (!parsed) return;
    if (parsed.page !== lastReportedPage) {
      reportSlideChange(parsed.page, parsed.total, "canva-dom");
    }
  });
  obs.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["aria-label", "data-testid"],
  });

  // Presenter button-click capture — Canva renders next/prev as <button>s with
  // varying aria-labels. We listen in the capture phase so theme/wrapper
  // handlers can't swallow it. Also captures next/prev clicks while editing.
  document.addEventListener(
    "click",
    (e: MouseEvent) => {
      const info = parseCanvaUrl(window.location.href);
      if (info.mode !== "presenter" && info.mode !== "editor") return;
      const target = e.target as Element | null;
      const btn = target?.closest("button, [role='button']") as HTMLElement | null;
      if (!btn) return;
      const label = (
        btn.getAttribute("aria-label") ||
        btn.getAttribute("title") ||
        btn.textContent ||
        ""
      ).toLowerCase();
      if (!label) return;
      // Fullscreen present keeps the URL on /edit; treat it as live presenting.
      const presenting = info.mode === "presenter" || inFullscreenPresent;
      const source: "canva-button" | "canva-button-editor" = presenting
        ? "canva-button"
        : "canva-button-editor";
      if (/next|forward/.test(label)) {
        send("slide_change", {
          source,
          direction: "next",
          label,
          url: window.location.href,
        });
      } else if (/prev|back/.test(label)) {
        send("slide_change", {
          source,
          direction: "prev",
          label,
          url: window.location.href,
        });
      } else if (
        info.mode === "presenter" &&
        /exit|close|leave/.test(label) &&
        /present|fullscreen/.test(label)
      ) {
        send("marker", {
          kind: "canva-exit-presenter",
          url: window.location.href,
        });
      }
    },
    true,
  );

  // Keyboard activity — while in presenter OR editor mode. Do NOT preventDefault.
  // In editor mode we tag a distinct source so downstream tools can distinguish
  // edit-time scrubbing from live presentation.
  document.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      const info = parseCanvaUrl(window.location.href);
      if (info.mode !== "presenter" && info.mode !== "editor") return;
      // Don't react when the user is typing in an input, textarea, or
      // contenteditable surface — Canva's editor is full of text boxes.
      const target = e.target as Element | null;
      if (
        target &&
        ((target as Element).matches?.("input,textarea,[contenteditable=true]") ||
          (target as HTMLElement).isContentEditable)
      ) {
        return;
      }
      let direction: "next" | "prev" | null = null;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        direction = "next";
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        direction = "prev";
      }
      if (!direction) return;
      // Fullscreen present keeps the URL on /edit; treat it as live presenting.
      const presenting = info.mode === "presenter" || inFullscreenPresent;
      const source: "canva-key" | "canva-key-editor" = presenting
        ? "canva-key"
        : "canva-key-editor";
      // When the URL carries no page (editor + fullscreen present), best effort
      // via DOM hints; otherwise emit direction-only.
      let page: number | null = null;
      if (info.page === null) {
        const dom = readDomPage();
        if (dom) page = dom.page;
      }
      const payload: Payload = {
        source,
        direction,
        key: e.key,
        url: window.location.href,
      };
      if (page !== null) payload.page = page;
      send("slide_change", payload);
    },
    true,
  );

  // Notify on tab navigating away.
  window.addEventListener("beforeunload", () => {
    if (presenterStartFired) maybeFirePresenterEnd();
  });

  // First-slide nudge once any DOM has rendered.
  setTimeout(() => {
    const info = parseCanvaUrl(window.location.href);
    if (info.page !== null) {
      reportSlideChange(info.page, null, "canva-url");
    } else {
      const dom = readDomPage();
      if (dom) reportSlideChange(dom.page, dom.total, "canva-dom");
    }
  }, 1000);
}
