/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        percentile.test.ts
 * @description UT-060: nearest-rank percentile, latency summary and properties.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { percentile, percentileSorted, summarizeLatency } from '../../src/stats/percentile.js';

describe('UT-060 percentile (nearest rank)', () => {
  it('follows P(p) = sorted[ceil(p/100 * n) - 1]', () => {
    const xs = [15, 20, 35, 40, 50];
    expect(percentile(xs, 30)).toBe(20); // ceil(1.5) = 2 -> index 1
    expect(percentile(xs, 40)).toBe(20); // ceil(2.0) = 2 -> index 1
    expect(percentile(xs, 50)).toBe(35); // ceil(2.5) = 3 -> index 2
    expect(percentile(xs, 100)).toBe(50);
  });

  it('classic 100-sample example: P95 is the 95th value', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile(xs, 99)).toBe(99);
    expect(percentile(xs, 50)).toBe(50);
  });

  it('does not depend on input order and does not mutate it', () => {
    const xs = [5, 1, 4, 2, 3];
    const copy = [...xs];
    expect(percentile(xs, 60)).toBe(3);
    expect(xs).toEqual(copy);
  });

  it('p = 0 returns the minimum; a single sample returns itself', () => {
    expect(percentile([9, 3, 7], 0)).toBe(3);
    expect(percentile([42], 95)).toBe(42);
  });

  it('rejects an empty set and an invalid p', () => {
    expect(() => percentile([], 50)).toThrow(RangeError);
    expect(() => percentile([1], -1)).toThrow(RangeError);
    expect(() => percentile([1], 101)).toThrow(RangeError);
    expect(() => percentile([1], Number.NaN)).toThrow(RangeError);
    expect(() => percentileSorted([], 50)).toThrow(RangeError);
  });

  it('summarizeLatency returns P50, P95, P99 and the count; empty gives zeros', () => {
    const xs = Float64Array.from({ length: 200 }, (_, i) => i + 1);
    expect(summarizeLatency(xs)).toEqual({ p50: 100, p95: 190, p99: 198, samples: 200 });
    expect(summarizeLatency([])).toEqual({ p50: 0, p95: 0, p99: 0, samples: 0 });
  });

  it('PT: the result is always one of the samples and is monotonic in p', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1e6, noNaN: true }), { minLength: 1, maxLength: 300 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (xs, a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          const pl = percentile(xs, lo);
          const ph = percentile(xs, hi);
          return xs.includes(pl) && xs.includes(ph) && pl <= ph;
        },
      ),
    );
  });

  it('PT: P100 is the maximum and at least p% of samples are <= P(p)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -1000, max: 1000 }), { minLength: 1, maxLength: 300 }),
        fc.integer({ min: 1, max: 100 }),
        (xs, p) => {
          expect(percentile(xs, 100)).toBe(Math.max(...xs));
          const v = percentile(xs, p);
          const below = xs.filter((x) => x <= v).length;
          return below / xs.length >= p / 100 - 1e-12;
        },
      ),
    );
  });
});
