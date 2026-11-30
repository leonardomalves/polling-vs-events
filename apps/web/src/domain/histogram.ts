/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        histogram.ts
 * @description Cumulative Prometheus histograms: aggregation over series, delta between two scrapes and linear-interpolated quantiles.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { parseValue, selectSamples, type Exposition, type Labels } from './prometheus';

/** Cumulative buckets: `cumulative[i]` counts observations <= `bounds[i]`; the last bound is +Inf. */
export interface Histogram {
  bounds: number[];
  cumulative: number[];
}

/** Aggregates the `<base>_bucket` series that pass the filter (the filter sees all labels). */
export function readHistogram(
  exp: Exposition,
  base: string,
  filter?: (labels: Labels) => boolean,
): Histogram | null {
  const byBound = new Map<number, number>();
  for (const sample of selectSamples(exp, `${base}_bucket`, filter)) {
    const le = sample.labels['le'];
    const bound = le === undefined ? null : parseValue(le);
    if (bound === null || Number.isNaN(bound) || Number.isNaN(sample.value)) continue;
    byBound.set(bound, (byBound.get(bound) ?? 0) + sample.value);
  }
  if (byBound.size === 0) return null;
  const bounds = [...byBound.keys()].sort((a, b) => a - b);
  if (bounds[bounds.length - 1] !== Number.POSITIVE_INFINITY) return null; // malformed: no +Inf bucket
  return { bounds, cumulative: bounds.map((b) => byBound.get(b) ?? 0) };
}

export function totalCount(h: Histogram): number {
  return h.cumulative[h.cumulative.length - 1] ?? 0;
}

/**
 * Observations between two scrapes (`cur` minus `prev`). Null when the layouts differ or a counter
 * went backwards (process restart), because the interval is then unknowable.
 */
export function histogramDelta(prev: Histogram | null, cur: Histogram | null): Histogram | null {
  if (prev === null || cur === null) return null;
  if (prev.bounds.length !== cur.bounds.length) return null;
  const cumulative: number[] = [];
  for (let i = 0; i < cur.bounds.length; i++) {
    if (prev.bounds[i] !== cur.bounds[i]) return null;
    const diff = (cur.cumulative[i] ?? 0) - (prev.cumulative[i] ?? 0);
    if (diff < 0) return null;
    cumulative.push(diff);
  }
  return { bounds: cur.bounds, cumulative };
}

/**
 * Quantile by linear interpolation inside the bucket that holds the rank (same method as PromQL).
 * Null without observations. A rank inside the +Inf bucket answers the highest finite bound.
 */
export function histogramQuantile(h: Histogram | null, q: number): number | null {
  if (h === null || q < 0 || q > 1) return null;
  const total = totalCount(h);
  if (!(total > 0)) return null;
  const rank = q * total;
  for (let i = 0; i < h.bounds.length; i++) {
    const cum = h.cumulative[i] ?? 0;
    if (cum < rank) continue;
    const bound = h.bounds[i] ?? Number.POSITIVE_INFINITY;
    if (bound === Number.POSITIVE_INFINITY) {
      return i === 0 ? null : (h.bounds[i - 1] ?? null);
    }
    const lower = i === 0 ? Math.min(0, bound) : (h.bounds[i - 1] ?? 0);
    const lowerCum = i === 0 ? 0 : (h.cumulative[i - 1] ?? 0);
    const inBucket = cum - lowerCum;
    if (inBucket <= 0) return bound;
    return lower + (bound - lower) * ((rank - lowerCum) / inBucket);
  }
  return null;
}

export interface BucketCount {
  /** Upper bound in seconds (Infinity for the last bucket). */
  upper: number;
  lower: number;
  count: number;
}

/** Per-bucket (non cumulative) counts of a delta histogram, for distribution charts. */
export function bucketCounts(h: Histogram | null): BucketCount[] {
  if (h === null) return [];
  const out: BucketCount[] = [];
  let prevCum = 0;
  let lower = 0;
  for (let i = 0; i < h.bounds.length; i++) {
    const upper = h.bounds[i] ?? Number.POSITIVE_INFINITY;
    const cum = h.cumulative[i] ?? 0;
    out.push({ upper, lower, count: Math.max(0, cum - prevCum) });
    prevCum = cum;
    lower = upper;
  }
  return out;
}
