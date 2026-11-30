/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        delivery.ts
 * @description Client-side delivery scoreboard: latency (receipt time minus ticket.updatedAt), percentiles and events per second.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

/** Window (ms) of the scoreboard. */
export const DELIVERY_WINDOW_MS = 60_000;

export interface DeliverySample {
  /** Receipt time, epoch ms. */
  at: number;
  /** Delivery latency in ms. */
  latencyMs: number;
}

export interface DeliveryStats {
  count: number;
  p50: number | null;
  p95: number | null;
  /** Receipts per second over the most recent `rateWindowMs`. */
  perSecond: number;
  /** Receipts per second, one bucket per second, oldest first (for the mini chart). */
  buckets: number[];
  /** Samples dropped because the receipt preceded updatedAt (clock skew). */
  discarded: number;
}

/**
 * Latency premise: browser and server share the same clock (same machine in the lab), so
 * `Date.now()` at receipt minus `Date.parse(ticket.updatedAt)` is the delivery time. Samples with a
 * negative result are discarded instead of being clamped.
 */
export function latencyOf(receivedAtMs: number, updatedAt: string): number | null {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return null;
  const latency = receivedAtMs - updated;
  return latency < 0 ? null : latency;
}

/** Nearest-rank percentile with linear interpolation between ranks; null without samples. */
export function percentile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] as number;
  const b = sorted[hi] as number;
  return a + (b - a) * (pos - lo);
}

export interface DeliveryTracker {
  record(receivedAtMs: number, updatedAt: string): void;
  stats(nowMs: number): DeliveryStats;
  reset(): void;
}

export function createDeliveryTracker(
  windowMs: number = DELIVERY_WINDOW_MS,
  rateWindowMs = 10_000,
): DeliveryTracker {
  let samples: DeliverySample[] = [];
  let discarded = 0;
  return {
    record(receivedAtMs, updatedAt) {
      const latencyMs = latencyOf(receivedAtMs, updatedAt);
      if (latencyMs === null) {
        discarded++;
        return;
      }
      samples.push({ at: receivedAtMs, latencyMs });
    },
    stats(nowMs) {
      samples = samples.filter((s) => s.at > nowMs - windowMs);
      const sorted = samples.map((s) => s.latencyMs).sort((a, b) => a - b);
      const buckets = new Array<number>(Math.ceil(windowMs / 1000)).fill(0);
      for (const s of samples) {
        const index = buckets.length - 1 - Math.floor((nowMs - s.at) / 1000);
        if (index >= 0 && index < buckets.length) buckets[index] = (buckets[index] ?? 0) + 1;
      }
      const recent = samples.filter((s) => s.at > nowMs - rateWindowMs).length;
      return {
        count: samples.length,
        p50: percentile(sorted, 0.5),
        p95: percentile(sorted, 0.95),
        perSecond: recent / (rateWindowMs / 1000),
        buckets,
        discarded,
      };
    },
    reset() {
      samples = [];
      discarded = 0;
    },
  };
}
