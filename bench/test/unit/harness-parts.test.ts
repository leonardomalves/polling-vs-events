/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        harness-parts.test.ts
 * @description Pure parts of the harness and samplers: SSE parser, latency recorder, apply rule, ramp, Prometheus text, k6 summary, seed.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SseParser } from '../../src/clients/sseParser.js';
import {
  applyTicket,
  LatencyRecorder,
  newClientState,
  newCounters,
} from '../../src/clients/common.js';
import type { ClientContext } from '../../src/clients/common.js';
import { rampDelayMs } from '../../src/clients/host.js';
import { partitionIndices, sumCounters } from '../../src/clients/harness.js';
import { parsePrometheus, sumMetric } from '../../src/samplers/apiMetrics.js';
import { deltaCounters } from '../../src/samplers/pgStats.js';
import { parseWriterSummary } from '../../src/k6.js';
import { generateSeedTickets, mulberry32 } from '../../src/seed.js';

describe('SseParser', () => {
  it('parses retry, ready, ticket and ignores heartbeats', () => {
    const p = new SseParser();
    const frames = p.feed(
      'retry: 2000\n\nevent: ready\ndata: {"replay":"none"}\n\n: hb\n\nid: 7\nevent: ticket\ndata: {"id":7}\n\n',
    );
    expect(frames).toEqual([
      { event: 'message', data: '', retry: 2000 },
      { event: 'ready', data: '{"replay":"none"}' },
      { event: 'ticket', data: '{"id":7}', id: '7' },
    ]);
  });

  it('handles frames split across chunks at any byte', () => {
    const text = 'id: 3\nevent: ticket\ndata: {"a":1}\n\nevent: reset\ndata: {"cursor":9}\n\n';
    fc.assert(
      fc.property(fc.integer({ min: 0, max: text.length }), (cut) => {
        const p = new SseParser();
        const frames = [...p.feed(text.slice(0, cut)), ...p.feed(text.slice(cut))];
        return (
          frames.length === 2 &&
          frames[0]?.id === '3' &&
          frames[0]?.event === 'ticket' &&
          frames[1]?.event === 'reset' &&
          frames[1]?.id === undefined
        );
      }),
    );
  });

  it('accepts CRLF, multi data lines, fields without colon and invalid retry', () => {
    const p = new SseParser();
    const frames = p.feed(
      'event: x\r\ndata: a\r\ndata: b\r\nretry: abc\r\nunknown: 1\r\ndata\r\n\r\n',
    );
    expect(frames).toEqual([{ event: 'x', data: 'a\nb\n' }]);
  });

  it('a lone CR at the end waits for the next chunk', () => {
    const p = new SseParser();
    expect(p.feed('data: z\r')).toEqual([]);
    expect(p.feed('\n\r\n')).toEqual([{ event: 'message', data: 'z' }]);
  });

  it('a blank line without fields emits nothing', () => {
    expect(new SseParser().feed('\n\n\n')).toEqual([]);
  });
});

describe('LatencyRecorder and applyTicket', () => {
  const ctxOf = (recorder: LatencyRecorder): ClientContext =>
    ({ recorder, counters: newCounters() }) as unknown as ClientContext;

  it('records only after the window start and only for updatedAt >= start (same formula for both modes)', () => {
    const rec = new LatencyRecorder();
    expect(rec.record(1000, 900)).toBe(false); // before the window is set
    rec.setWindowStart(1000);
    expect(rec.record(1100, 999)).toBe(false);
    expect(rec.record(1100, Number.NaN)).toBe(false);
    expect(rec.record(1100, 1000)).toBe(true);
    expect(Array.from(rec.snapshot())).toEqual([100]);
    expect(rec.count).toBe(1);
  });

  it('grows beyond its initial capacity', () => {
    const rec = new LatencyRecorder();
    rec.setWindowStart(0);
    for (let i = 0; i < 5000; i++) rec.record(i + 5, i);
    expect(rec.count).toBe(5000);
    expect(rec.snapshot()[4999]).toBe(5);
  });

  it('apply rule: only a greater version is new information (RF-011)', () => {
    const rec = new LatencyRecorder();
    rec.setWindowStart(0);
    const ctx = ctxOf(rec);
    const state = newClientState(0);
    const t = (version: number) => ({
      id: 'a',
      version,
      changeSeq: version,
      updatedAt: new Date(10).toISOString(),
    });
    expect(applyTicket(ctx, state, t(1), 15)).toBe(true);
    expect(applyTicket(ctx, state, t(1), 16)).toBe(false);
    expect(applyTicket(ctx, state, t(0), 17)).toBe(false);
    expect(applyTicket(ctx, state, t(2), 18)).toBe(true);
    expect(Array.from(rec.snapshot())).toEqual([5, 8]);
    expect(ctx.counters.delivered).toBe(2);
    // snapshot application (no receipt time) stores but never records latency
    expect(applyTicket(ctx, state, { ...t(3), id: 'b' }, null)).toBe(true);
    expect(rec.count).toBe(2);
  });

  it('PT: applying the same updates in any order and with duplicates converges to the max version', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 20 }), { maxLength: 40 }), (versions) => {
        const ctx = ctxOf(new LatencyRecorder());
        const state = newClientState(0);
        for (const v of versions) {
          applyTicket(
            ctx,
            state,
            { id: 'a', version: v, changeSeq: v, updatedAt: '2026-01-01T00:00:00Z' },
            null,
          );
        }
        return state.versions.get('a') === (versions.length ? Math.max(...versions) : undefined);
      }),
    );
  });
});

describe('host and harness helpers', () => {
  it('ramp delay spreads clients uniformly over the ramp', () => {
    expect(rampDelayMs(0, 100, 10)).toBe(0);
    expect(rampDelayMs(50, 100, 10)).toBe(5000);
    expect(rampDelayMs(99, 100, 10)).toBe(9900);
    expect(rampDelayMs(0, 0, 10)).toBe(0);
  });

  it('partitions client indices evenly across hosts', () => {
    const parts = partitionIndices(10, 4);
    expect(parts.map((p) => p.length).sort()).toEqual([2, 2, 3, 3]);
    expect(parts.flat().sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(partitionIndices(2, 5)).toHaveLength(2);
    expect(partitionIndices(3, 0)).toHaveLength(1);
  });

  it('sums counters', () => {
    const a = { ...newCounters(), connected: 2, calls: 3, serverErrors: 1, resets: 1 };
    const b = {
      ...newCounters(),
      connected: 5,
      calls: 4,
      networkErrors: 2,
      delivered: 9,
      reconnects: 1,
    };
    expect(sumCounters([a, b])).toEqual({
      connected: 7,
      calls: 7,
      serverErrors: 1,
      networkErrors: 2,
      resets: 1,
      reconnects: 1,
      delivered: 9,
    });
  });
});

describe('Prometheus text and counters', () => {
  const text = [
    '# HELP db_queries_total Queries',
    '# TYPE db_queries_total counter',
    'db_queries_total{op="read"} 120',
    'db_queries_total{op="write"} 30',
    'redis_subscriber_connected 1',
    'events_published_total{result="error"} 3 1700000000000',
    'weird_value NaN',
    'le_bucket{le="+Inf"} +Inf',
    'esc{a="x\\"y"} 2',
    'not a metric line',
    '',
  ].join('\n');

  it('parses samples with and without labels', () => {
    const lines = parsePrometheus(text);
    expect(sumMetric(lines, 'db_queries_total')).toBe(150);
    expect(sumMetric(lines, 'db_queries_total', { op: 'read' })).toBe(120);
    expect(sumMetric(lines, 'redis_subscriber_connected')).toBe(1);
    expect(sumMetric(lines, 'events_published_total', { result: 'error' })).toBe(3);
    expect(sumMetric(lines, 'events_published_total', { result: 'ok' })).toBeNull();
    expect(sumMetric(lines, 'missing')).toBeNull();
    expect(sumMetric(lines, 'weird_value')).toBeNull();
    expect(lines.find((l) => l.name === 'le_bucket')?.value).toBe(Number.POSITIVE_INFINITY);
    expect(lines.find((l) => l.name === 'esc')?.labels['a']).toBe('x"y');
  });

  it('delta of pg_stat_statements counters never goes negative (after a reset)', () => {
    expect(deltaCounters({ reads: 10, writes: 5 }, { reads: 40, writes: 9 })).toEqual({
      reads: 30,
      writes: 4,
      total: 34,
    });
    expect(deltaCounters({ reads: 10, writes: 5 }, { reads: 0, writes: 0 })).toEqual({
      reads: 0,
      writes: 0,
      total: 0,
    });
  });
});

describe('k6 summary parsing', () => {
  it('reads the flat layout of --summary-export', () => {
    const s = parseWriterSummary({
      metrics: {
        iterations: { count: 990, rate: 10 },
        dropped_iterations: { count: 10, rate: 0.1 },
        write_duration: { avg: 4, 'p(95)': 12.5 },
        write_errors: { count: 2 },
      },
    });
    expect(s).toEqual({ emitted: 990, dropped: 10, planned: 1000, p95Ms: 12.5, errors: 2 });
  });

  it('reads the values layout and defaults missing metrics to zero', () => {
    const s = parseWriterSummary({
      metrics: {
        iterations: { values: { count: 50 } },
        write_duration: { values: { 'p(95)': 3 } },
      },
    });
    expect(s).toEqual({ emitted: 50, dropped: 0, planned: 50, p95Ms: 3, errors: 0 });
  });

  it('rejects a document without metrics', () => {
    expect(() => parseWriterSummary({})).toThrow(/metrics/);
    expect(() => parseWriterSummary(null)).toThrow(/metrics/);
    expect(parseWriterSummary({ metrics: { iterations: 5 } }).emitted).toBe(0);
  });
});

describe('seed', () => {
  it('is deterministic for the same count and seed', () => {
    expect(generateSeedTickets(50)).toEqual(generateSeedTickets(50));
    expect(generateSeedTickets(50, 1)).not.toEqual(generateSeedTickets(50, 2));
  });

  it('respects the schema limits and valid enums', () => {
    for (const t of generateSeedTickets(500)) {
      expect(t.title.length).toBeGreaterThanOrEqual(1);
      expect(t.title.length).toBeLessThanOrEqual(120);
      expect(t.description.length).toBeLessThanOrEqual(2000);
      expect(['open', 'in_progress', 'resolved', 'closed']).toContain(t.status);
      expect(['low', 'normal', 'high']).toContain(t.priority);
    }
    expect(generateSeedTickets(0)).toEqual([]);
    expect(generateSeedTickets(200)).toHaveLength(200);
  });

  it('mulberry32 yields floats in [0, 1) and repeats for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(b()).toBe(x);
    }
  });
});
