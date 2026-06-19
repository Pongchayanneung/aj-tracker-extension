// YouTube content script. Binds to <video> and pushes play/pause/seek events
// back to the background service worker.

import type { EventType } from "../background/types";

type Payload = Record<string, unknown>;

const VIDEO_SELECTOR = "video.html5-main-video";

let boundVideo: HTMLVideoElement | null = null;
let lastVideoId: string | null = null;
let metaSent = false;

function send(eventType: EventType, payload?: Payload): void {
  try {
    chrome.runtime.sendMessage({ type: "event", eventType, payload });
  } catch {
    /* extension context invalidated — ignore */
  }
}

function getVideoId(): string | null {
  try {
    const url = new URL(window.location.href);
    return url.searchParams.get("v");
  } catch {
    return null;
  }
}

function getChannel(): string | null {
  const metaAuthor = document.querySelector<HTMLMetaElement>('meta[itemprop="author"]');
  if (metaAuthor?.content) return metaAuthor.content;
  const linkName = document.querySelector<HTMLLinkElement>(
    'link[itemprop="name"]',
  );
  if (linkName?.getAttribute("content")) return linkName.getAttribute("content");
  // Fallback: visible channel name on watch page.
  const a = document.querySelector<HTMLAnchorElement>(
    "#text.ytd-channel-name a, ytd-channel-name a",
  );
  if (a?.textContent) return a.textContent.trim();
  return null;
}

function payloadFor(video: HTMLVideoElement): Payload {
  return {
    videoId: lastVideoId,
    currentTime: video.currentTime,
    playbackRate: video.playbackRate,
  };
}

function sendMetaIfNeeded(video: HTMLVideoElement): void {
  const id = getVideoId();
  if (!id) return;
  if (id === lastVideoId && metaSent) return;
  lastVideoId = id;
  metaSent = true;
  send("yt_meta", {
    videoId: id,
    title: document.title,
    channel: getChannel(),
    duration: Number.isFinite(video.duration) ? video.duration : null,
    url: window.location.href,
  });
}

function bindVideo(video: HTMLVideoElement): void {
  if (boundVideo === video) return;
  // Detach old listeners by replacing the reference; listeners on the old
  // element will simply stop firing once the element leaves the DOM.
  boundVideo = video;

  const onLoaded = () => sendMetaIfNeeded(video);
  const onPlay = () => {
    sendMetaIfNeeded(video);
    send("yt_play", payloadFor(video));
  };
  const onPause = () => send("yt_pause", payloadFor(video));
  const onSeeked = () => send("yt_seek", payloadFor(video));
  const onRate = () => send("yt_ratechange", payloadFor(video));
  const onEnded = () => send("yt_ended", payloadFor(video));

  video.addEventListener("loadedmetadata", onLoaded);
  video.addEventListener("play", onPlay);
  video.addEventListener("pause", onPause);
  video.addEventListener("seeked", onSeeked);
  video.addEventListener("ratechange", onRate);
  video.addEventListener("ended", onEnded);

  // Already past loadedmetadata?
  if (video.readyState >= 1 && Number.isFinite(video.duration)) {
    sendMetaIfNeeded(video);
  }
}

function tryBind(): void {
  const v = document.querySelector<HTMLVideoElement>(VIDEO_SELECTOR);
  if (v) bindVideo(v);
}

// Watch for SPA navigations.
document.addEventListener("yt-navigate-finish", () => {
  metaSent = false;
  lastVideoId = null;
  // YT may rebuild the player; retry a few times.
  tryBind();
  setTimeout(tryBind, 500);
  setTimeout(tryBind, 1500);
});

// Fallback observer in case the video element is replaced.
const observer = new MutationObserver(() => {
  const v = document.querySelector<HTMLVideoElement>(VIDEO_SELECTOR);
  if (v && v !== boundVideo) bindVideo(v);
});
observer.observe(document.documentElement, { childList: true, subtree: true });

tryBind();
