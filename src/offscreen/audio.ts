// Offscreen microphone capture + chunk upload. Mirrors the recorder app's
// audio pipeline (MediaRecorder 15s webm/opus chunks -> sha256 -> presign ->
// PUT -> finalize) so the extension records AJ's voice without a recorder tab.
//
// Mic permission must already be granted for the extension origin (via the
// options page) — an offscreen document can't show a permission prompt.

const TIMESLICE_MS = 15_000;
const AUDIO_BITS = 64_000;

export interface AudioCaptureConfig {
  apiBase: string;
  sessionId: string;
  token: string;
  sessionStartedAt: number; // epoch ms — shared clock origin with slide events
}

type ErrorSink = (message: string) => void;

function trimSlash(s: string): string {
  return s.endsWith("/") ? s.slice(0, -1) : s;
}

function pickMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm"];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "audio/webm";
}

async function sha256(buf: ArrayBuffer): Promise<{ hex: string; base64: string }> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const bytes = new Uint8Array(digest);
  let hex = "";
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
    bin += String.fromCharCode(bytes[i]);
  }
  return { hex, base64: btoa(bin) };
}

export class AudioCapture {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private seq = 0;
  private prevMs = 0;
  private readonly mime = pickMime();
  private uploadChain: Promise<void> = Promise.resolve();
  private storageOff = false;

  constructor(
    private readonly cfg: AudioCaptureConfig,
    private readonly onError: ErrorSink,
  ) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    this.prevMs = Math.max(0, Date.now() - this.cfg.sessionStartedAt);
    const rec = new MediaRecorder(this.stream, {
      mimeType: this.mime,
      audioBitsPerSecond: AUDIO_BITS,
    });
    this.recorder = rec;
    rec.ondataavailable = (e: BlobEvent) => {
      if (!e.data || e.data.size === 0) return;
      const seq = this.seq++;
      const msStart = this.prevMs;
      const msEnd = Math.max(msStart, Date.now() - this.cfg.sessionStartedAt);
      this.prevMs = msEnd;
      // Serialize uploads so retries/ordering stay simple.
      this.uploadChain = this.uploadChain.then(() =>
        this.uploadChunk(e.data, seq, msStart, msEnd).catch((err) =>
          this.onError(err instanceof Error ? err.message : String(err)),
        ),
      );
    };
    rec.start(TIMESLICE_MS);
  }

  private async uploadChunk(
    blob: Blob,
    seq: number,
    msStart: number,
    msEnd: number,
  ): Promise<void> {
    if (this.storageOff) return;
    const base = trimSlash(this.cfg.apiBase);
    const buf = await blob.arrayBuffer();
    const { hex, base64 } = await sha256(buf);

    const presignRes = await fetch(`${base}/api/sessions/${this.cfg.sessionId}/audio-chunks`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-share-token": this.cfg.token },
      body: JSON.stringify({
        seq,
        msStart,
        msEnd,
        mime: this.mime,
        sha256Hex: hex,
        sha256Base64: base64,
        bytes: buf.byteLength,
      }),
    });
    if (!presignRes.ok) {
      const text = await presignRes.text().catch(() => "");
      if (presignRes.status === 503 && text.includes("r2_not_configured")) {
        this.storageOff = true; // stop hammering when storage is off
        this.onError("audio storage off (r2_not_configured)");
        return;
      }
      throw new Error(`presign_failed ${presignRes.status}`);
    }
    const presign = (await presignRes.json()) as {
      data?: { chunkId: string; putUrl: string; headers: Record<string, string> };
    };
    if (!presign.data) throw new Error("presign_invalid");

    const putRes = await fetch(presign.data.putUrl, {
      method: "PUT",
      headers: presign.data.headers,
      body: blob,
    });
    if (!putRes.ok) throw new Error(`put_failed ${putRes.status}`);

    const finRes = await fetch(
      `${base}/api/sessions/${this.cfg.sessionId}/audio-chunks/${presign.data.chunkId}/finalize`,
      { method: "POST", headers: { "x-share-token": this.cfg.token } },
    );
    if (!finRes.ok) throw new Error(`finalize_failed ${finRes.status}`);
  }

  async stop(): Promise<void> {
    try {
      this.recorder?.stop();
    } catch {
      /* already stopped */
    }
    this.recorder = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    // Let any in-flight uploads settle.
    await this.uploadChain.catch(() => undefined);
  }
}
