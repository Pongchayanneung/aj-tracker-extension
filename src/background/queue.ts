import type { OutboundEvent } from "./types";

// Simple in-memory FIFO. Service workers in MV3 are short-lived but the
// "alarms" wakeup keeps the worker alive long enough to flush. If the worker
// goes idle the queue is lost; that is acceptable for v0.1 (best-effort).
const buffer: OutboundEvent[] = [];

export function enqueue(ev: OutboundEvent): void {
  buffer.push(ev);
}

export function size(): number {
  return buffer.length;
}

export function drain(max: number): OutboundEvent[] {
  return buffer.splice(0, max);
}

export function requeueFront(events: OutboundEvent[]): void {
  // Put the unsent slice back at the head so order is preserved.
  buffer.unshift(...events);
}

export function clear(): void {
  buffer.length = 0;
}
