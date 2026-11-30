/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        reduction.test.ts
 * @description UT-061: median, spread, reduction, theoretical expectation and container CPU math.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  expectedReductionPercent,
  median,
  reductionPercent,
  reductionSummary,
  spread,
} from '../../src/stats/reduction.js';
import {
  cpuPercentBetween,
  cpuSeries,
  memoryUsageBytes,
  summarizeContainerWindow,
} from '../../src/stats/cpu.js';

describe('UT-061 median and spread', () => {
  it('median of odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });
  it('spread gives median, min and max', () => {
    expect(spread([5, 1, 9])).toEqual({ median: 5, min: 1, max: 9 });
  });
  it('rejects empty lists', () => {
    expect(() => median([])).toThrow(RangeError);
    expect(() => spread([])).toThrow(RangeError);
  });
  it('PT: min <= median <= max', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1e6, max: 1e6, noNaN: true }), { minLength: 1 }),
        (xs) => {
          const s = spread(xs);
          return s.min <= s.median && s.median <= s.max;
        },
      ),
    );
  });
});

describe('UT-061 reduction', () => {
  it('(1 - events/polling) * 100', () => {
    expect(reductionPercent(100, 10)).toBeCloseTo(90, 10);
    expect(reductionPercent(100, 100)).toBe(0);
    expect(reductionPercent(100, 150)).toBeCloseTo(-50, 10);
  });
  it('is undefined for a non-positive or invalid baseline', () => {
    expect(reductionPercent(0, 5)).toBeNull();
    expect(reductionPercent(-1, 5)).toBeNull();
    expect(reductionPercent(Number.NaN, 5)).toBeNull();
    expect(reductionPercent(10, Number.POSITIVE_INFINITY)).toBeNull();
  });
  it('PT: a lower events rate never gives a lower reduction', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1e6, noNaN: true }),
        fc.double({ min: 0, max: 1e6, noNaN: true }),
        fc.double({ min: 0, max: 1e6, noNaN: true }),
        (poll, a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          return (reductionPercent(poll, lo) as number) >= (reductionPercent(poll, hi) as number);
        },
      ),
    );
  });
});

describe('UT-061 theoretical expectation C/T / (C/T + W)', () => {
  it('C=1000, T=2 s, W=20 is about 96%', () => {
    expect(expectedReductionPercent(1000, 2, 20)).toBeCloseTo(96.1538, 3);
  });
  it('no writes means 100%; no clients and no writes means 0', () => {
    expect(expectedReductionPercent(10, 1, 0)).toBe(100);
    expect(expectedReductionPercent(0, 1, 0)).toBe(0);
  });
  it('rejects invalid arguments', () => {
    expect(() => expectedReductionPercent(-1, 2, 20)).toThrow(RangeError);
    expect(() => expectedReductionPercent(1, 0, 20)).toThrow(RangeError);
    expect(() => expectedReductionPercent(1, 2, -1)).toThrow(RangeError);
  });
  it('PT: always within [0, 100] and increasing in clients', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20000 }),
        fc.double({ min: 0.25, max: 60, noNaN: true }),
        fc.integer({ min: 1, max: 1000 }),
        (c, t, w) => {
          const v = expectedReductionPercent(c, t, w);
          return v >= 0 && v <= 100 && expectedReductionPercent(c + 1, t, w) >= v;
        },
      ),
    );
  });
});

describe('UT-061 reductionSummary', () => {
  it('median from the medians of each mode, min and max from the paired repeats', () => {
    const s = reductionSummary(
      [100, 120, 110],
      [10, 12, 9],
      [
        { repeat: 1, polling: 100, events: 10 },
        { repeat: 2, polling: 120, events: 12 },
        { repeat: 3, polling: 110, events: 9 },
      ],
    );
    expect(s).not.toBeNull();
    expect(s?.median).toBeCloseTo((1 - 10 / 110) * 100, 10);
    expect(s?.max).toBeCloseTo((1 - 9 / 110) * 100, 10);
    expect(s?.min).toBeLessThanOrEqual(s?.median ?? 0);
  });
  it('without pairs min and max equal the median', () => {
    expect(reductionSummary([100], [20], [])).toEqual({ median: 80, min: 80, max: 80 });
  });
  it('is null when a mode has no values or the baseline is zero', () => {
    expect(reductionSummary([], [1], [])).toBeNull();
    expect(reductionSummary([1], [], [])).toBeNull();
    expect(reductionSummary([0], [1], [])).toBeNull();
  });
  it('ignores pairs whose ratio is undefined', () => {
    const s = reductionSummary([100], [10], [{ repeat: 1, polling: 0, events: 1 }]);
    expect(s).toEqual({ median: 90, min: 90, max: 90 });
  });
});

describe('container CPU and memory math', () => {
  it('delta usage / delta time * 100 (100% = one core)', () => {
    expect(
      cpuPercentBetween({ atMs: 0, totalUsageNs: 0 }, { atMs: 1000, totalUsageNs: 5e8 }),
    ).toBeCloseTo(50, 10);
    expect(
      cpuPercentBetween({ atMs: 0, totalUsageNs: 0 }, { atMs: 1000, totalUsageNs: 2e9 }),
    ).toBeCloseTo(200, 10);
  });
  it('returns null when time did not advance or the counter went back', () => {
    expect(
      cpuPercentBetween({ atMs: 5, totalUsageNs: 0 }, { atMs: 5, totalUsageNs: 1 }),
    ).toBeNull();
    expect(
      cpuPercentBetween({ atMs: 0, totalUsageNs: 9 }, { atMs: 1000, totalUsageNs: 1 }),
    ).toBeNull();
  });
  it('cpuSeries skips non-computable intervals', () => {
    const series = cpuSeries([
      { atMs: 0, totalUsageNs: 0 },
      { atMs: 1000, totalUsageNs: 1e9 },
      { atMs: 1000, totalUsageNs: 2e9 },
      { atMs: 2000, totalUsageNs: 2.5e9 },
    ]);
    expect(series.length).toBe(2);
    expect(series[0]).toBeCloseTo(100, 10);
  });
  it('memory subtracts inactive file cache (cgroup v2, v1) and never goes negative', () => {
    expect(memoryUsageBytes({ usage: 1000, stats: { inactive_file: 300 } })).toBe(700);
    expect(memoryUsageBytes({ usage: 1000, stats: { total_inactive_file: 100 } })).toBe(900);
    expect(memoryUsageBytes({ usage: 1000, stats: { cache: 50 } })).toBe(950);
    expect(memoryUsageBytes({ usage: 10, stats: { inactive_file: 99 } })).toBe(0);
    expect(memoryUsageBytes({})).toBe(0);
  });
  it('window summary uses only samples inside the window', () => {
    const samples = [0, 1, 2, 3, 4, 5].map((s) => ({
      atMs: s * 1000,
      totalUsageNs: s * 1e9,
      memBytes: s * 100,
      onlineCpus: 4,
    }));
    const sum = summarizeContainerWindow(samples, 2000, 5000);
    expect(sum).not.toBeNull();
    expect(sum?.cpuPercentMean).toBeCloseTo(100, 10);
    expect(sum?.memBytesMax).toBe(500);
    expect(sum?.onlineCpus).toBe(4);
    expect(sum?.intervals).toBe(3);
    expect(summarizeContainerWindow(samples, 0, 500)).toBeNull();
  });
  it('window summary is null when the counter is not comparable', () => {
    const bad = [
      { atMs: 0, totalUsageNs: 10, memBytes: 1 },
      { atMs: 1000, totalUsageNs: 5, memBytes: 1 },
    ];
    expect(summarizeContainerWindow(bad, 0, 1000)).toBeNull();
  });
  it('window summary reports a null capacity when the sample has none', () => {
    const one = [
      { atMs: 0, totalUsageNs: 0, memBytes: 1 },
      { atMs: 1000, totalUsageNs: 1e9, memBytes: 2 },
    ];
    const sum = summarizeContainerWindow(one, 0, 1000);
    expect(sum?.cpuPercentMean).toBeCloseTo(100, 10);
    expect(sum?.cpuPercentP95).toBeCloseTo(100, 10);
    expect(sum?.onlineCpus).toBeNull();
  });
});
