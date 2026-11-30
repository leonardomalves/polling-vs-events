/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        histogram.test.ts
 * @description Histogram aggregation, delta between scrapes, interpolated quantiles and bucket counts (edge cases included).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import {
  bucketCounts,
  histogramDelta,
  histogramQuantile,
  readHistogram,
  totalCount,
  type Histogram,
} from './histogram';
import { parseExposition } from './prometheus';

const h = (cumulative: number[], bounds = [0.1, 0.2, 0.5, Infinity]): Histogram => ({
  bounds,
  cumulative,
});

describe('readHistogram', () => {
  const text = [
    'd_bucket{le="0.1",route="/a"} 2',
    'd_bucket{le="+Inf",route="/a"} 4',
    'd_bucket{le="0.1",route="/b"} 1',
    'd_bucket{le="+Inf",route="/b"} 1',
  ].join('\n');
  const exp = parseExposition(text);

  it('sums the series that pass the filter, ordered by bound', () => {
    expect(readHistogram(exp, 'd')).toEqual({ bounds: [0.1, Infinity], cumulative: [3, 5] });
    expect(readHistogram(exp, 'd', (l) => l['route'] === '/a')).toEqual({
      bounds: [0.1, Infinity],
      cumulative: [2, 4],
    });
  });

  it('returns null when absent, filtered out or lacking +Inf', () => {
    expect(readHistogram(exp, 'none')).toBeNull();
    expect(readHistogram(exp, 'd', () => false)).toBeNull();
    expect(readHistogram(parseExposition('x_bucket{le="1"} 3'), 'x')).toBeNull();
  });
});

describe('histogramDelta', () => {
  it('subtracts the previous scrape', () => {
    expect(histogramDelta(h([1, 2, 3, 4]), h([2, 4, 6, 9]))?.cumulative).toEqual([1, 2, 3, 5]);
  });

  it('is null on a counter reset, on different layouts and on missing input', () => {
    expect(histogramDelta(h([5, 6, 7, 8]), h([1, 2, 3, 4]))).toBeNull();
    expect(histogramDelta(h([1, 2], [0.1, Infinity]), h([1, 2, 3, 4]))).toBeNull();
    expect(histogramDelta(h([1, 1, 1, 1], [0.1, 0.2, 0.6, Infinity]), h([2, 2, 2, 2]))).toBeNull();
    expect(histogramDelta(null, h([1, 1, 1, 1]))).toBeNull();
    expect(histogramDelta(h([1, 1, 1, 1]), null)).toBeNull();
  });
});

describe('histogramQuantile', () => {
  it('interpolates linearly inside the bucket', () => {
    // 10 observations, all in (0.1, 0.2]: p50 is the middle of that bucket
    const d = h([0, 10, 10, 10]);
    expect(histogramQuantile(d, 0.5)).toBeCloseTo(0.15, 10);
    expect(histogramQuantile(d, 1)).toBeCloseTo(0.2, 10);
  });

  it('starts the first bucket at zero', () => {
    expect(histogramQuantile(h([10, 10, 10, 10]), 0.5)).toBeCloseTo(0.05, 10);
  });

  it('answers the highest finite bound when the rank falls in +Inf', () => {
    expect(histogramQuantile(h([0, 0, 0, 10]), 0.95)).toBe(0.5);
    expect(histogramQuantile(h([5, 5, 5, 5], [Infinity]), 0.5)).toBeNull();
    expect(histogramQuantile({ bounds: [Infinity], cumulative: [3] }, 0.5)).toBeNull();
  });

  it('is null without observations, without a histogram or for an invalid quantile', () => {
    expect(histogramQuantile(h([0, 0, 0, 0]), 0.5)).toBeNull();
    expect(histogramQuantile(null, 0.5)).toBeNull();
    expect(histogramQuantile(h([1, 1, 1, 1]), 1.5)).toBeNull();
    expect(histogramQuantile(h([1, 1, 1, 1]), -0.1)).toBeNull();
  });

  it('handles very few observations', () => {
    expect(histogramQuantile(h([1, 1, 1, 1]), 0.95)).toBeCloseTo(0.095, 10);
  });

  it('skips empty buckets between populated ones', () => {
    const d = h([1, 1, 1, 2]);
    expect(histogramQuantile(d, 1)).toBe(0.5); // the second observation lives in +Inf
    expect(histogramQuantile(d, 0.5)).toBeCloseTo(0.1, 10);
  });
});

describe('bucketCounts and totalCount', () => {
  it('turns cumulative buckets into per-bucket counts', () => {
    const counts = bucketCounts(h([1, 3, 3, 7]));
    expect(counts.map((c) => c.count)).toEqual([1, 2, 0, 4]);
    expect(counts[0]).toMatchObject({ lower: 0, upper: 0.1 });
    expect(counts[3]).toMatchObject({ lower: 0.5, upper: Infinity });
    expect(totalCount(h([1, 3, 3, 7]))).toBe(7);
  });

  it('is empty for null', () => {
    expect(bucketCounts(null)).toEqual([]);
  });
});
