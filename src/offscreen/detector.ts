// Frame-diff slide detector for the offscreen tab-capture pipeline.
//
// Mirrors the recorder app's lib/record/screen.ts logic (downsample → grayscale
// fingerprint → mean-abs distance → change+settle boundary) but consumes a
// tabCapture <video> instead of getDisplayMedia, and numbers slides
// sequentially (the extension has no deck PDF to match against). Self-contained
// so the extension bundle has no cross-package import.

const FP_SIDE = 32;
const FP_LEN = FP_SIDE * FP_SIDE;
const SAMPLE_INTERVAL_MS = 500;
const CHANGE_THRESHOLD = 12;
const SETTLE_THRESHOLD = 4;

function fingerprint(ctx: CanvasRenderingContext2D): Uint8Array {
  const { data } = ctx.getImageData(0, 0, FP_SIDE, FP_SIDE);
  const out = new Uint8Array(FP_LEN);
  for (let i = 0; i < FP_LEN; i++) {
    out[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
  }
  return out;
}

function distance(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < FP_LEN; i++) sum += Math.abs(a[i] - b[i]);
  return sum / FP_LEN;
}

export interface DetectorBoundary {
  seq: number;
}

export class VideoSlideDetector {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private lastStable: Uint8Array | null = null;
  private prevSample: Uint8Array | null = null;
  private pending: Uint8Array | null = null;
  private seq = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly onBoundary: (b: DetectorBoundary) => void,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = FP_SIDE;
    this.canvas.height = FP_SIDE;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2d context unavailable");
    this.ctx = ctx;
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.sample(), SAMPLE_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private fire(fp: Uint8Array): void {
    this.lastStable = fp;
    this.pending = null;
    this.seq += 1;
    this.onBoundary({ seq: this.seq });
  }

  private sample(): void {
    if (this.video.readyState < 2) return;
    try {
      this.ctx.drawImage(this.video, 0, 0, FP_SIDE, FP_SIDE);
    } catch {
      return;
    }
    const fp = fingerprint(this.ctx);

    if (this.lastStable === null) {
      this.prevSample = fp;
      this.fire(fp);
      return;
    }
    const fromStable = distance(fp, this.lastStable);
    const fromPrev = this.prevSample ? distance(fp, this.prevSample) : 255;
    this.prevSample = fp;

    if (fromStable >= CHANGE_THRESHOLD && fromPrev <= SETTLE_THRESHOLD) {
      this.fire(fp);
    } else if (fromStable >= CHANGE_THRESHOLD) {
      this.pending = fp;
    } else if (this.pending && distance(fp, this.pending) <= SETTLE_THRESHOLD) {
      this.fire(fp);
    }
  }
}
