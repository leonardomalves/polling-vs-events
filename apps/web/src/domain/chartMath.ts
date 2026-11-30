/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        chartMath.ts
 * @description Pure chart geometry: "nice" axis scales, linear mapping, gap-aware line/area paths and nearest-point lookup.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export interface NiceScale {
  min: number;
  max: number;
  ticks: number[];
}

function niceNumber(range: number, round: boolean): number {
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / 10 ** exponent;
  let nice: number;
  if (round) nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  else nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

/** Axis from `min` to `max` with round tick steps (1, 2, 5 times a power of ten). */
export function niceScale(
  min: number,
  max: number,
  targetTicks = 5,
  integerOnly = false,
): NiceScale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  let lo = min;
  let hi = max;
  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
    if (min !== 0) lo -= pad;
    hi += pad;
  }
  // a (nearly) flat series: widen the span so ticks stay few, round and distinct
  const flatLimit = Math.abs(hi) * 0.01;
  if (hi - lo < flatLimit) {
    const pad = Math.abs(hi) * 0.05;
    if (!(min >= 0 && lo - pad < 0)) lo -= pad;
    else lo = 0;
    hi += pad;
  }
  const range = niceNumber(hi - lo, false);
  let step = niceNumber(range / Math.max(1, targetTicks - 1), true);
  if (integerOnly && step < 1) step = 1;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = niceMin; t <= niceMax + step / 2; t += step) {
    ticks.push(Number(t.toPrecision(12)));
  }
  return { min: niceMin, max: niceMax, ticks };
}

export type Scale = (value: number) => number;

export function linearScale(
  domainMin: number,
  domainMax: number,
  rangeMin: number,
  rangeMax: number,
): Scale {
  const span = domainMax - domainMin;
  if (span === 0) return () => (rangeMin + rangeMax) / 2;
  return (value) => rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}

export interface XY {
  x: number;
  y: number | null;
}

function fixed(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Runs of consecutive points with a value; a null value or a time gap above `maxGap` splits runs. */
export function segments(points: readonly XY[], maxGapX = Number.POSITIVE_INFINITY): XY[][] {
  const runs: XY[][] = [];
  let current: XY[] = [];
  let prevX: number | null = null;
  for (const p of points) {
    const broken = p.y === null || (prevX !== null && p.x - prevX > maxGapX);
    if (broken && current.length > 0) {
      runs.push(current);
      current = [];
    }
    if (p.y !== null) current.push(p);
    prevX = p.y === null ? null : p.x;
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

/** SVG path of a line; breaks at missing values (no interpolation across "sem dados"). */
export function linePath(points: readonly XY[], maxGapX?: number): string {
  return segments(points, maxGapX)
    .map((run) =>
      run.map((p, i) => `${i === 0 ? 'M' : 'L'}${fixed(p.x)} ${fixed(p.y as number)}`).join(''),
    )
    .join('');
}

/** SVG path of the area between the line and `baselineY`. Single-point runs produce no area. */
export function areaPath(points: readonly XY[], baselineY: number, maxGapX?: number): string {
  return segments(points, maxGapX)
    .filter((run) => run.length > 1)
    .map((run) => {
      const first = run[0] as XY;
      const last = run[run.length - 1] as XY;
      const top = run.map((p, i) => `${i === 0 ? 'M' : 'L'}${fixed(p.x)} ${fixed(p.y as number)}`);
      return `${top.join('')}L${fixed(last.x)} ${fixed(baselineY)}L${fixed(first.x)} ${fixed(baselineY)}Z`;
    })
    .join('');
}

/**
 * SVG path of the band between two lines that share their x positions (a stacked area). A point where
 * `upper` has no value, or a gap above `maxGapX`, splits the band; a missing `lower` counts as the baseline.
 */
export function bandPath(
  upper: readonly XY[],
  lower: readonly XY[],
  baselineY: number,
  maxGapX?: number,
): string {
  const runs = segments(upper, maxGapX).filter((run) => run.length > 1);
  return runs
    .map((run) => {
      const top = run.map((p, i) => `${i === 0 ? 'M' : 'L'}${fixed(p.x)} ${fixed(p.y as number)}`);
      const bottom = [...run].reverse().map((p) => {
        const under = lower.find((q) => q.x === p.x);
        return `L${fixed(p.x)} ${fixed(under?.y ?? baselineY)}`;
      });
      return `${top.join('')}${bottom.join('')}Z`;
    })
    .join('');
}

/**
 * Cumulative sums of series for a stacked chart: `result[k][i]` is the sum of series 0..k at index i.
 * A missing value counts as zero as long as some series has a value at that index; with none the index is null.
 */
export function stackSeries(series: readonly (readonly (number | null)[])[]): (number | null)[][] {
  const length = Math.max(0, ...series.map((s) => s.length));
  const out: (number | null)[][] = series.map(() => new Array<number | null>(length).fill(null));
  for (let i = 0; i < length; i++) {
    const any = series.some((s) => s[i] !== null && s[i] !== undefined);
    if (!any) continue;
    let sum = 0;
    series.forEach((s, k) => {
      sum += s[i] ?? 0;
      (out[k] as (number | null)[])[i] = sum;
    });
  }
  return out;
}

/** Index of the entry of `xs` (ascending) closest to `x`; -1 when empty. */
export function nearestIndex(xs: readonly number[], x: number): number {
  if (xs.length === 0) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] as number) < x) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs((xs[lo - 1] as number) - x) <= Math.abs((xs[lo] as number) - x)) {
    return lo - 1;
  }
  return lo;
}

/** Evenly spaced times between `from` and `to` (inclusive), `count` of them (at least 2). */
export function timeTicks(from: number, to: number, count: number): number[] {
  const n = Math.max(2, count);
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
}
