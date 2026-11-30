/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        chartMath.test.ts
 * @description Nice scales, linear mapping, gap-aware paths and nearest-point lookup.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import {
  areaPath,
  linePath,
  linearScale,
  nearestIndex,
  niceScale,
  segments,
  timeTicks,
  bandPath,
  stackSeries,
} from './chartMath';

describe('niceScale', () => {
  it('rounds to 1, 2 or 5 times a power of ten', () => {
    expect(niceScale(0, 97)).toMatchObject({ min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100] });
    expect(niceScale(0, 4.2).ticks).toEqual([0, 1, 2, 3, 4, 5]);
    expect(niceScale(0, 0.0123).max).toBeCloseTo(0.015, 10);
  });

  it('handles equal bounds and non-finite input', () => {
    const flat = niceScale(0, 0);
    expect(flat.min).toBe(0);
    expect(flat.max).toBeGreaterThan(0);
    const off = niceScale(50, 50);
    expect(off.min).toBeLessThan(50);
    expect(off.max).toBeGreaterThan(50);
    expect(niceScale(Number.NaN, 1)).toEqual({ min: 0, max: 1, ticks: [0, 1] });
  });

  it('widens a flat or nearly flat series into a sensible span', () => {
    const mib = 1024 * 1024;
    const near = niceScale(48.402344 * mib, 48.402345 * mib);
    expect(near.max - near.min).toBeGreaterThan(0.01 * 48.4 * mib);
    expect(near.ticks.length).toBeLessThanOrEqual(8);
    const zeroBase = niceScale(0, 48.402345 * mib);
    expect(zeroBase.min).toBe(0);
    const flatPositive = niceScale(5, 5.00001);
    expect(flatPositive.max - flatPositive.min).toBeGreaterThan(0.05);
    expect(niceScale(0, 0.0001).min).toBe(0);
  });

  it('can force integer ticks for counts', () => {
    expect(niceScale(0, 1, 5, true).ticks).toEqual([0, 1]);
    expect(niceScale(0, 1, 5).ticks.length).toBeGreaterThan(2);
  });
});

describe('linearScale', () => {
  it('maps the domain to the range, also inverted', () => {
    expect(linearScale(0, 10, 0, 100)(5)).toBe(50);
    expect(linearScale(0, 10, 200, 100)(10)).toBe(100);
    expect(linearScale(5, 5, 0, 100)(5)).toBe(50);
  });
});

describe('paths', () => {
  const pts = [
    { x: 0, y: 10 },
    { x: 10, y: 20 },
    { x: 20, y: null },
    { x: 30, y: 5 },
    { x: 40, y: 6 },
  ];

  it('splits runs at missing values: no line through "sem dados"', () => {
    expect(segments(pts)).toHaveLength(2);
    expect(linePath(pts)).toBe('M0 10L10 20M30 5L40 6');
  });

  it('splits runs at time gaps', () => {
    const gap = [
      { x: 0, y: 1 },
      { x: 10, y: 2 },
      { x: 100, y: 3 },
    ];
    expect(segments(gap, 50)).toHaveLength(2);
    expect(linePath(gap, 50)).toBe('M0 1L10 2M100 3');
  });

  it('builds one closed area per run with two or more points', () => {
    expect(areaPath(pts, 50)).toBe('M0 10L10 20L10 50L0 50ZM30 5L40 6L40 50L30 50Z');
    expect(areaPath([{ x: 0, y: 1 }], 9)).toBe('');
    expect(linePath([])).toBe('');
  });

  it('generates a path with one command per point for N points', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 7 }));
    expect(linePath(many).match(/[ML]/g)).toHaveLength(50);
  });
});

describe('stacked areas', () => {
  it('stackSeries adds the series up, counting a missing value as zero while another has one', () => {
    const stacked = stackSeries([
      [1, null, null, 4],
      [2, 3, null, null],
    ]);
    expect(stacked[0]).toEqual([1, 0, null, 4]);
    expect(stacked[1]).toEqual([3, 3, null, 4]);
    expect(stackSeries([])).toEqual([]);
  });

  it('bandPath fills between the upper and the lower line and splits at gaps', () => {
    const upper = [
      { x: 0, y: 10 },
      { x: 10, y: 12 },
      { x: 20, y: null },
      { x: 30, y: 8 },
      { x: 40, y: 9 },
    ];
    const lower = [
      { x: 0, y: 20 },
      { x: 10, y: 20 },
      { x: 20, y: 20 },
      { x: 30, y: 20 },
      { x: 40, y: 20 },
    ];
    const d = bandPath(upper, lower, 30);
    expect(d.match(/Z/g)).toHaveLength(2);
    expect(d).toContain('M0 10L10 12L10 20L0 20Z');
    // without a lower line the band closes on the baseline
    expect(bandPath(upper.slice(0, 2), [], 30)).toBe('M0 10L10 12L10 30L0 30Z');
    // a single point makes no band
    expect(bandPath([{ x: 0, y: 1 }], [], 30)).toBe('');
  });
});

describe('nearestIndex and timeTicks', () => {
  it('finds the closest x', () => {
    const xs = [0, 10, 20, 30];
    expect(nearestIndex(xs, -5)).toBe(0);
    expect(nearestIndex(xs, 14)).toBe(1);
    expect(nearestIndex(xs, 16)).toBe(2);
    expect(nearestIndex(xs, 99)).toBe(3);
    expect(nearestIndex([], 1)).toBe(-1);
  });

  it('spreads time ticks evenly, at least two', () => {
    expect(timeTicks(0, 100, 3)).toEqual([0, 50, 100]);
    expect(timeTicks(0, 100, 1)).toEqual([0, 100]);
  });
});
