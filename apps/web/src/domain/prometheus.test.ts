/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        prometheus.test.ts
 * @description Parser checks against the real /metrics of the API (fixture) and edge cases of the exposition format.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import metricsText from '../test/fixtures/metrics.txt?raw';
import { gaugeValue, parseExposition, parseValue, selectSamples, sumSamples } from './prometheus';

describe('parseValue', () => {
  it('reads numbers, infinities and NaN, and rejects garbage', () => {
    expect(parseValue('12.5')).toBe(12.5);
    expect(parseValue('1e3')).toBe(1000);
    expect(parseValue('-3')).toBe(-3);
    expect(parseValue('+Inf')).toBe(Number.POSITIVE_INFINITY);
    expect(parseValue('Inf')).toBe(Number.POSITIVE_INFINITY);
    expect(parseValue('-Inf')).toBe(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(parseValue('NaN'))).toBe(true);
    expect(parseValue('')).toBeNull();
    expect(parseValue('abc')).toBeNull();
    expect(parseValue('1.2.3')).toBeNull();
  });
});

describe('parseExposition with the real /metrics fixture', () => {
  const exp = parseExposition(metricsText);

  it('parses every line without skipping any', () => {
    expect(exp.skipped).toBe(0);
    expect(exp.samples.length).toBeGreaterThan(150);
  });

  it('keeps HELP and TYPE', () => {
    expect(exp.types['http_requests_total']).toBe('counter');
    expect(exp.types['db_pool_connections']).toBe('gauge');
    expect(exp.types['sse_event_lag_seconds']).toBe('histogram');
    expect(exp.help['sse_max_connections']).toContain('SSE_MAX_CONNECTIONS');
  });

  it('reads labeled counters, gauges and histogram series', () => {
    expect(sumSamples(exp, 'db_queries_total', (l) => l['op'] === 'write')).toBeGreaterThan(0);
    expect(gaugeValue(exp, 'db_pool_connections', (l) => l['state'] === 'waiting')).toBe(0);
    expect(gaugeValue(exp, 'sse_max_connections')).toBe(10000);
    const lag = selectSamples(exp, 'sse_event_lag_seconds_bucket');
    expect(lag.at(-1)?.labels['le']).toBe('+Inf');
    expect(lag.at(-1)?.value).toBeGreaterThan(0);
  });

  it('returns null (never 0) for a metric that does not exist', () => {
    expect(sumSamples(exp, 'does_not_exist')).toBeNull();
    expect(gaugeValue(exp, 'does_not_exist')).toBeNull();
  });
});

describe('parseExposition edge cases', () => {
  it('unescapes label values and accepts trailing commas and timestamps', () => {
    const line = String.raw`m{path="C:\\dir",msg="say \"hi\"\nbye",} 3 1700000000000`;
    const exp = parseExposition(['# HELP m A help line', '# TYPE m gauge', line].join('\n'));
    expect(exp.samples).toHaveLength(1);
    expect(exp.samples[0]?.labels['path']).toBe('C:\\dir');
    expect(exp.samples[0]?.labels['msg']).toBe('say "hi"\nbye');
    expect(exp.samples[0]?.value).toBe(3);
  });

  it('handles NaN, infinities and values without labels', () => {
    const exp = parseExposition('a NaN\nb +Inf\nc{x="1"} -Inf');
    expect(Number.isNaN(exp.samples[0]?.value)).toBe(true);
    expect(exp.samples[1]?.value).toBe(Number.POSITIVE_INFINITY);
    expect(exp.samples[2]?.value).toBe(Number.NEGATIVE_INFINITY);
    expect(sumSamples(exp, 'a')).toBeNull(); // NaN is "no data"
    expect(gaugeValue(exp, 'a')).toBeNull();
  });

  it('counts malformed lines and keeps the good ones', () => {
    const exp = parseExposition(
      [
        'good 1',
        '1bad 2',
        'unterminated{a="x} 3',
        'novalue{a="x"}',
        'badkey{="x"} 1',
        'nokey{a} 1',
        'ok2 2',
      ].join('\n'),
    );
    expect(exp.samples.map((s) => s.name)).toEqual(['good', 'ok2']);
    expect(exp.skipped).toBe(5);
  });

  it('ignores unknown comments and unknown types, and tolerates CRLF and blank lines', () => {
    const exp = parseExposition('# a comment\r\n# TYPE x weird\r\n\r\nx 1\r\n');
    expect(exp.samples).toHaveLength(1);
    expect(exp.types['x']).toBeUndefined();
  });
});
