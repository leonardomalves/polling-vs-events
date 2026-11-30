/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        percentile.ts
 * @description Nearest-rank percentile over a sample set (docs/03 section 9.2); pure, no I/O.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

/**
 * Nearest-rank percentile: P(p) = sorted[ceil(p/100 * n) - 1].
 * `p` is in [0, 100]; `p = 0` returns the minimum. Throws on empty input or invalid `p`.
 * The input does not need to be sorted and is never mutated.
 */
export function percentile(samples: ArrayLike<number>, p: number): number {
  if (samples.length === 0) throw new RangeError('percentile: empty sample set');
  if (!Number.isFinite(p) || p < 0 || p > 100) {
    throw new RangeError(`percentile: p must be within [0, 100], got ${p}`);
  }
  const sorted = Float64Array.from(samples).sort();
  return percentileSorted(sorted, p);
}

/** Same as {@link percentile} but assumes `sorted` is ascending (avoids re-sorting for several percentiles). */
export function percentileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) throw new RangeError('percentile: empty sample set');
  const rank = Math.ceil((p / 100) * n);
  const index = Math.min(n - 1, Math.max(0, rank - 1));
  return sorted[index] as number;
}

export interface LatencySummary {
  p50: number;
  p95: number;
  p99: number;
  samples: number;
}

/** P50/P95/P99 and sample count; an empty set yields zeros with `samples = 0` (the run is then invalid upstream). */
export function summarizeLatency(samples: ArrayLike<number>): LatencySummary {
  if (samples.length === 0) return { p50: 0, p95: 0, p99: 0, samples: 0 };
  const sorted = Float64Array.from(samples).sort();
  return {
    p50: percentileSorted(sorted, 50),
    p95: percentileSorted(sorted, 95),
    p99: percentileSorted(sorted, 99),
    samples: sorted.length,
  };
}
