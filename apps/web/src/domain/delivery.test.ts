/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        delivery.test.ts
 * @description Delivery latency, percentiles, rate and window sliding of the client-side scoreboard.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { createDeliveryTracker, latencyOf, percentile } from './delivery';

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const at = (msBefore: number): string => new Date(NOW - msBefore).toISOString();

describe('latencyOf', () => {
  it('is the receipt time minus updatedAt', () => {
    expect(latencyOf(NOW, at(250))).toBe(250);
  });

  it('rejects an unparsable date and a receipt before updatedAt (clock skew)', () => {
    expect(latencyOf(NOW, 'not a date')).toBeNull();
    expect(latencyOf(NOW, at(-100))).toBeNull();
  });
});

describe('percentile', () => {
  it('interpolates between ranks and is null for no samples', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([10], 0.95)).toBe(10);
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(percentile([0, 100], 0.95)).toBeCloseTo(95, 10);
  });
});

describe('createDeliveryTracker', () => {
  it('computes p50, p95, count and the per-second rate', () => {
    const t = createDeliveryTracker();
    for (const latency of [10, 20, 30, 40, 1000]) t.record(NOW - 1000, at(1000 + latency));
    const s = t.stats(NOW);
    expect(s.count).toBe(5);
    expect(s.p50).toBe(30);
    expect(s.p95).toBeCloseTo(808, 5);
    expect(s.perSecond).toBe(0.5); // 5 receipts over the 10 s rate window
    expect(s.buckets.at(-2)).toBe(5);
  });

  it('has no latency without samples, but a real zero rate', () => {
    const s = createDeliveryTracker().stats(NOW);
    expect(s.p50).toBeNull();
    expect(s.p95).toBeNull();
    expect(s.perSecond).toBe(0);
    expect(s.count).toBe(0);
    expect(s.buckets).toHaveLength(60);
  });

  it('slides: samples older than the window disappear', () => {
    const t = createDeliveryTracker(60_000);
    t.record(NOW, at(100));
    expect(t.stats(NOW).count).toBe(1);
    expect(t.stats(NOW + 61_000).count).toBe(0);
  });

  it('counts skewed samples as discarded and can reset', () => {
    const t = createDeliveryTracker();
    t.record(NOW, at(-5000));
    expect(t.stats(NOW).discarded).toBe(1);
    expect(t.stats(NOW).count).toBe(0);
    t.record(NOW, at(5));
    t.reset();
    expect(t.stats(NOW)).toMatchObject({ count: 0, discarded: 0 });
  });
});
