/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        thresholds.test.ts
 * @description Limits mirroring infra/prometheus/alerts.yml, tile levels and the health rollup.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import type { IndicatorId, TelemetryPoint } from './telemetry';
import {
  THRESHOLDS,
  evaluate,
  isFresh,
  levelsFor,
  summarizeHealth,
  type HealthInput,
} from './thresholds';

const NOW = 1_700_000_000_000;

function point(v: Partial<Record<IndicatorId, number | null>>, t = NOW): TelemetryPoint {
  return { t, v: v as TelemetryPoint['v'], httpBuckets: null };
}

describe('THRESHOLDS origins', () => {
  it('labels every limit with where it comes from; limits not in alerts.yml are presentation choices', () => {
    const all = Object.entries(THRESHOLDS).filter(
      (
        entry,
      ): entry is [string, (typeof THRESHOLDS)[keyof typeof THRESHOLDS] & { origin: string }] =>
        typeof entry[1] === 'object',
    );
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const [name, limit] of all) {
      expect(['alerts.yml', 'slo', 'presentation'], name).toContain(limit.origin);
    }
    expect(THRESHOLDS.sseCapacityPct.origin).toBe('alerts.yml');
    expect(THRESHOLDS.sseCapacityPct.criticalOrigin).toBe('presentation');
    expect(THRESHOLDS.httpErrorPct.criticalOrigin).toBe('presentation');
    expect(THRESHOLDS.sseLagP95Seconds.origin).toBe('slo');
    expect(THRESHOLDS.eventsGap.origin).toBe('presentation');
  });
});

describe('evaluate', () => {
  it('is unknown without a value, attention above the limit and critical at the critical limit', () => {
    expect(evaluate(null, THRESHOLDS.sseCapacityPct)).toBe('unknown');
    expect(evaluate(Number.NaN, THRESHOLDS.sseCapacityPct)).toBe('unknown');
    expect(evaluate(90, THRESHOLDS.sseCapacityPct)).toBe('ok'); // strictly above
    expect(evaluate(90.1, THRESHOLDS.sseCapacityPct)).toBe('attention');
    expect(evaluate(100, THRESHOLDS.sseCapacityPct)).toBe('critical');
    expect(evaluate(0, THRESHOLDS.poolWaiting)).toBe('ok');
    expect(evaluate(1, THRESHOLDS.poolWaiting)).toBe('attention');
  });
});

describe('levelsFor', () => {
  it('flags capacity, buffer, pool and latency conditions', () => {
    const l = levelsFor([
      point({
        sseClientsPct: 95,
        replayFillPct: 91,
        poolWaiting: 2,
        sseLagP95: 0.3,
        lagSamples: 50,
        httpErrorPct: 0.5,
        httpRps: 3,
      }),
    ]);
    expect(l['sse-clients']).toBe('attention');
    expect(l['replay-fill']).toBe('attention');
    expect(l['pool-waiting']).toBe('attention');
    expect(l['sse-lag-p95']).toBe('critical');
    expect(l['error-rate']).toBe('attention');
    expect(l['http-rps']).toBe('ok');
    expect(l['cpu']).toBe('unknown');
  });

  it('does not judge a quantile built from fewer than 20 samples', () => {
    const lag = (samples: number | null) =>
      levelsFor([point({ sseLagP95: 0.9, lagSamples: samples })])['sse-lag-p95'];
    expect(lag(19)).toBe('unknown');
    expect(lag(0)).toBe('unknown');
    expect(lag(null)).toBe('unknown');
    expect(lag(20)).toBe('critical');
  });

  it('flags lost events: published above received by more than one, over the window', () => {
    const gap = (value: number | null) => levelsFor([point({ eventsGap: value })]).fanout;
    expect(gap(null)).toBe('unknown');
    expect(gap(0)).toBe('ok');
    expect(gap(1)).toBe('ok');
    expect(gap(2)).toBe('attention');
    expect(gap(-5)).toBe('ok');
  });

  it('flags publish errors seen in the last minute only', () => {
    const recent = [
      point({ publishErrorsDelta: 1 }, NOW - 30_000),
      point({ publishErrorsDelta: 0 }, NOW),
    ];
    expect(levelsFor(recent)['publish-errors']).toBe('attention');
    const old = [
      point({ publishErrorsDelta: 1 }, NOW - 90_000),
      point({ publishErrorsDelta: 0 }, NOW),
    ];
    expect(levelsFor(old)['publish-errors']).toBe('ok');
  });

  it('flags dropped and rejected connections, and is unknown without any point', () => {
    const l = levelsFor([point({ droppedSlow: 1, droppedError: 0, rejectedTotal: 2 })]);
    expect(l['sse-dropped']).toBe('attention');
    expect(l['sse-rejected']).toBe('attention');
    const clean = levelsFor([point({ droppedSlow: 0, droppedError: 0, rejectedTotal: 0 })]);
    expect(clean['sse-dropped']).toBe('ok');
    expect(clean['sse-rejected']).toBe('ok');
    const none = levelsFor([]);
    expect(Object.values(none).every((x) => x === 'unknown')).toBe(true);
  });
});

describe('isFresh', () => {
  it('allows three intervals, at least five seconds', () => {
    expect(isFresh(null, 2000)).toBe(false);
    expect(isFresh(6000, 2000)).toBe(true);
    expect(isFresh(6001, 2000)).toBe(false);
    expect(isFresh(5000, 500)).toBe(true);
    expect(isFresh(5001, 500)).toBe(false);
    expect(isFresh(30_000, 10_000)).toBe(true);
    expect(isFresh(30_001, 10_000)).toBe(false);
  });
});

describe('summarizeHealth', () => {
  const healthy = [
    point({ sseClientsPct: 1, replayFillPct: 1, poolWaiting: 0, httpErrorPct: 0, subscriberUp: 1 }),
  ];
  const base: HealthInput = { points: healthy, collection: 'ok', ageMs: 1000, intervalMs: 2000 };

  it('is Operacional when everything is within limits', () => {
    expect(summarizeHealth(base)).toEqual({ health: 'ok', label: 'Operacional', reasons: [] });
  });

  it('is Sem dados before the first scrape and while connecting', () => {
    expect(summarizeHealth({ ...base, points: [] }).health).toBe('no-data');
    expect(summarizeHealth({ ...base, collection: 'connecting' }).health).toBe('no-data');
  });

  it('is Sem dados when the collection failed or is late, naming ApiDown after 30 s', () => {
    const failing = summarizeHealth({ ...base, collection: 'stale', ageMs: 8000 });
    expect(failing.health).toBe('no-data');
    expect(failing.reasons[0]).toContain('atrasada');
    const down = summarizeHealth({ ...base, collection: 'error', ageMs: 31_000 });
    expect(down.reasons[0]).toContain('ApiDown');
    const late = summarizeHealth({ ...base, ageMs: 60_000 });
    expect(late.health).toBe('no-data');
    expect(summarizeHealth({ ...base, ageMs: null }).health).toBe('no-data');
  });

  it('is Degradado with reasons, critical ones first', () => {
    const s = summarizeHealth({
      ...base,
      points: [
        point({
          sseClientsPct: 95,
          sseLagP95: 0.5,
          lagSamples: 100,
          poolWaiting: 0,
          subscriberUp: 1,
        }),
      ],
    });
    expect(s.health).toBe('degraded');
    expect(s.label).toBe('Degradado');
    expect(s.reasons[0]).toContain('lag no servidor');
    expect(s.reasons.some((r) => r.includes('capacidade de conexões SSE'))).toBe(true);
  });

  it('is Degradado when the Redis subscription is down', () => {
    const s = summarizeHealth({ ...base, points: [point({ subscriberUp: 0 })] });
    expect(s.health).toBe('degraded');
    expect(s.reasons[0]).toContain('Redis');
  });
});
