/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        format.test.ts
 * @description pt-BR formatting with units, "sem dados" for missing values, ages, clocks and trends.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import {
  NO_DATA,
  formatAge,
  formatBytes,
  niceAxis,
  formatClock,
  formatRelative,
  formatSeconds,
  decimalsForStep,
  formatAxisTicks,
  formatTrend,
  formatValue,
  noData,
} from './format';

describe('formatValue', () => {
  it('never turns a missing value into zero', () => {
    for (const kind of [
      'reqps',
      'qps',
      'evps',
      'seconds',
      'percent',
      'bytes',
      'count',
      'cores',
    ] as const) {
      expect(formatValue(kind, null).text).toBe(NO_DATA);
      expect(formatValue(kind, undefined).text).toBe(NO_DATA);
      expect(formatValue(kind, Number.NaN).text).toBe(NO_DATA);
    }
    expect(noData()).toEqual({ value: 'sem dados', unit: '', text: 'sem dados' });
  });

  it('uses pt-BR separators and unit suffixes', () => {
    // rates carry one decimal, whatever their size
    expect(formatValue('reqps', 3.9712)).toMatchObject({ value: '4,0', unit: 'req/s' });
    expect(formatValue('reqps', 45.67).value).toBe('45,7');
    expect(formatValue('reqps', 1234.44).value).toBe('1.234,4');
    expect(formatValue('reqps', 0).text).toBe('0,0 req/s');
    expect(formatValue('qps', 2).unit).toBe('consultas/s');
    expect(formatValue('evps', 2).unit).toBe('eventos/s');
    expect(formatValue('percent', 0.91)).toMatchObject({ value: '0,91', unit: '%' });
    expect(formatValue('percent', 12.34).value).toBe('12,3');
    // one decimal, two below 1 %
    expect(formatValue('percent', 0.1).value).toBe('0,10');
    expect(formatValue('percent', 1).value).toBe('1,0');
    expect(formatValue('percent', 0).text).toBe('0,00 %');
    expect(formatValue('count', 11111).text).toBe('11.111');
    expect(formatValue('cores', 0.5).text).toBe('0,5 núcleos');
  });
});

describe('formatSeconds', () => {
  it('chooses ms below one second and s above', () => {
    expect(formatSeconds(0).text).toBe('0 ms');
    // ms: one decimal below 10 ms, none from 10 ms on
    expect(formatSeconds(0.00095).text).toBe('1,0 ms');
    expect(formatSeconds(0.0095).text).toBe('9,5 ms');
    expect(formatSeconds(0.0475).text).toBe('48 ms');
    expect(formatSeconds(0.25).text).toBe('250 ms');
    expect(formatSeconds(2.5).text).toBe('2,5 s');
    expect(formatSeconds(1).text).toBe('1,0 s');
    expect(formatSeconds(12.34).text).toBe('12,3 s');
  });
});

describe('formatBytes', () => {
  it('uses MiB and switches to GiB', () => {
    expect(formatBytes(56_025_088).text).toBe('53,4 MiB');
    expect(formatBytes(300 * 1024 * 1024).text).toBe('300 MiB');
    expect(formatBytes(2 * 1024 ** 3).text).toBe('2 GiB');
  });
});

describe('niceAxis (scale computed in the display unit)', () => {
  const mib = 1024 * 1024;

  it('memory in bytes gives 0 / 20 / 40 / 60 MiB, whole numbers without decimals', () => {
    const axis = niceAxis('bytes', 0, 53.4 * mib);
    expect(axis.ticks.map((t) => t / mib)).toEqual([0, 20, 40, 60]);
    expect(formatAxisTicks('bytes', axis.ticks)).toEqual(['0 MiB', '20 MiB', '40 MiB', '60 MiB']);
  });

  it('latencies use ms below one second and s above, with round ticks', () => {
    const ms = niceAxis('seconds', 0, 0.0475);
    expect(ms.ticks.map((t) => Math.round(t * 1e6) / 1000)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(formatAxisTicks('seconds', ms.ticks)).toEqual([
      '0 ms',
      '10 ms',
      '20 ms',
      '30 ms',
      '40 ms',
      '50 ms',
    ]);
    const s = niceAxis('seconds', 0, 2.3);
    expect(formatAxisTicks('seconds', s.ticks)[1]).toMatch(/s$/);
    expect(s.max).toBeGreaterThanOrEqual(2.3);
    const loop = niceAxis('seconds', 0, 0.0105);
    expect(formatAxisTicks('seconds', loop.ticks).every((l) => l.endsWith(' ms'))).toBe(true);
  });

  it('percent and counts keep their own scale', () => {
    expect(niceAxis('percent', 0, 100).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceAxis('count', 0, 1).ticks).toEqual([0, 1]);
  });
});

describe('formatAxisTicks', () => {
  it('picks decimals from the tick step', () => {
    expect(formatAxisTicks('percent', [0, 0.5, 1])).toEqual(['0,0 %', '0,5 %', '1,0 %']);
    expect(formatAxisTicks('percent', [0, 0.25, 0.5, 0.75, 1])).toEqual([
      '0,00 %',
      '0,25 %',
      '0,50 %',
      '0,75 %',
      '1,00 %',
    ]);
    expect(formatAxisTicks('percent', [0, 20, 40, 100])).toEqual(['0 %', '20 %', '40 %', '100 %']);
  });

  it('never repeats a label on one axis (percent and ms)', () => {
    for (const ticks of [
      [0, 0.1, 0.2, 0.3, 0.4, 0.5],
      [0, 0.5, 1, 1.5],
      [0, 0.02, 0.04, 0.06],
    ]) {
      const labels = formatAxisTicks('percent', ticks);
      expect(new Set(labels).size).toBe(labels.length);
    }
    const ms = formatAxisTicks('seconds', [0, 0.0005, 0.001, 0.0015]);
    expect(ms).toEqual(['0,0 ms', '0,5 ms', '1,0 ms', '1,5 ms']);
    expect(new Set(ms).size).toBe(ms.length);
    expect(formatAxisTicks('seconds', [0, 1, 2, 3])).toEqual(['0 s', '1 s', '2 s', '3 s']);
    expect(formatAxisTicks('seconds', [0, 0.002, 0.004])).toEqual(['0 ms', '2 ms', '4 ms']);
  });

  it('never prints more than two decimals nor a repeated label', () => {
    const mib = 1024 * 1024;
    const flat = [48.402344, 48.402344, 48.402345, 48.402345].map((v) => v * mib);
    const labels = formatAxisTicks('bytes', flat);
    for (const l of labels)
      expect(l.replace(/\D*\d+(,\d+)?.*/, '$1').length).toBeLessThanOrEqual(3);
    const filled = labels.filter((l) => l !== '');
    expect(new Set(filled).size).toBe(filled.length);
    expect(filled).toEqual(['48,40 MiB']);
    const odd = formatAxisTicks('percent', [0, 0.001, 0.002]);
    expect(odd.filter((l) => l !== '').every((l) => /^\d+(,\d{1,2})? %$/.test(l))).toBe(true);
  });

  it('handles MiB, counts, reqps, single ticks and empty input', () => {
    const mib = 1024 * 1024;
    expect(formatAxisTicks('bytes', [52 * mib, 53 * mib])).toEqual(['52 MiB', '53 MiB']);
    expect(formatAxisTicks('count', [0, 1000, 2000])).toEqual(['0', '1.000', '2.000']);
    expect(formatAxisTicks('reqps', [0, 0.5, 1])).toEqual(['0,0', '0,5', '1,0']);
    expect(formatAxisTicks('percent', [5])).toEqual(['5 %']);
    expect(formatAxisTicks('percent', [])).toEqual([]);
    expect(decimalsForStep(0)).toBe(0);
    expect(decimalsForStep(1 / 3)).toBe(6);
  });
});

describe('time formatting', () => {
  it('formats the age of the last scrape', () => {
    expect(formatAge(1234)).toBe('1,2 s');
    expect(formatAge(-5)).toBe('0,0 s');
    expect(formatAge(125_000)).toBe('2 min 5 s');
  });

  it('formats relative axis labels and clocks', () => {
    expect(formatRelative(0)).toBe('agora');
    expect(formatRelative(30_000)).toBe('-30 s');
    expect(formatRelative(240_000)).toBe('-4 min');
    expect(formatRelative(90_000)).toBe('-1 min 30 s');
    expect(formatClock(new Date(2026, 10, 29, 7, 5, 9).getTime())).toBe('07:05:09');
  });

  it('formats trends in words', () => {
    expect(formatTrend('flat', 1)).toBe('estável');
    expect(formatTrend('up', 12.4)).toBe('subindo 12 %');
    expect(formatTrend('down', -3.75 * 2)).toBe('caindo 7,5 %');
    expect(formatTrend('up', null)).toBe('subindo');
  });
});
