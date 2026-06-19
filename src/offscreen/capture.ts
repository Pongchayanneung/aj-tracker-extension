// Offscreen capture host. MV3 service workers have no DOM, so tabCapture frames
// are consumed here: getUserMedia turns a streamId from the worker into a
// MediaStream, a hidden <video> plays it, and VideoSlideDetector reports slide
// boundaries which we forward to the worker as slide_change events.

import { VideoSlideDetector } from "./detector";
import { AudioCapture, type AudioCaptureConfig } from "./audio";

interface StartMsg {
  type: "offscreen_start";
  streamId: string;
}
interface StopMsg {
  type: "offscreen_stop";
}
interface AudioStartMsg extends AudioCaptureConfig {
  type: "offscreen_audio_start";
}
interface AudioStopMsg {
  type: "offscreen_audio_stop";
}
type OffscreenMsg = StartMsg | StopMsg | AudioStartMsg | AudioStopMsg;

let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let detector: VideoSlideDetector | null = null;
let audio: AudioCapture | null = null;

function reportAudioError(message: string): void {
  try {
    void chrome.runtime.sendMessage({
      type: "event",
      eventType: "marker",
      payload: { kind: "audio-error", message },
    });
  } catch {
    /* worker asleep */
  }
}

async function startAudio(cfg: AudioCaptureConfig): Promise<void> {
  await stopAudio();
  const cap = new AudioCapture(cfg, reportAudioError);
  try {
    await cap.start();
    audio = cap;
  } catch (err) {
    reportAudioError(err instanceof Error ? err.message : String(err));
  }
}

async function stopAudio(): Promise<void> {
  const a = audio;
  audio = null;
  await a?.stop();
}

async function startCapture(streamId: string): Promise<void> {
  await stopCapture();
  // Chromium tab-capture constraint shape (not standard MediaTrackConstraints).
  const constraints = {
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
      },
    },
  } as unknown as MediaStreamConstraints;

  stream = await navigator.mediaDevices.getUserMedia(constraints);
  const el = document.createElement("video");
  el.srcObject = stream;
  el.muted = true;
  await el.play().catch(() => undefined);
  video = el;

  detector = new VideoSlideDetector(el, (b) => {
    try {
      void chrome.runtime.sendMessage({
        type: "event",
        eventType: "slide_change",
        payload: { source: "tabcapture", seq: b.seq },
      });
    } catch {
      /* worker asleep — event dropped */
    }
  });
  detector.start();
}

async function stopCapture(): Promise<void> {
  detector?.stop();
  detector = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) {
    video.srcObject = null;
    video = null;
  }
}

chrome.runtime.onMessage.addListener((msg: OffscreenMsg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "offscreen_start") {
    void startCapture(msg.streamId);
  } else if (msg.type === "offscreen_stop") {
    void stopCapture();
  } else if (msg.type === "offscreen_audio_start") {
    void startAudio(msg);
  } else if (msg.type === "offscreen_audio_stop") {
    void stopAudio();
  }
});
