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

  it('is unknown without any point', () => {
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

describe('dropped SSE connections: the increase of the last minute decides, never the total', () => {
  const total = { droppedSlow: 2, droppedError: 0 }; // the API already dropped 2 once

  it('a recent increase is attention and goes back to ok after 60 s without new drops', () => {
    const recent = [
      point({ droppedDelta: 0, ...total }, NOW - 30_000),
      point({ droppedDelta: 1 }, NOW - 20_000),
      point({ droppedDelta: 0, ...total }, NOW),
    ];
    expect(levelsFor(recent)['sse-dropped']).toBe('attention');
    // 61 s later the same drop is outside the window
    const later = [...recent, point({ droppedDelta: 0, ...total }, NOW + 41_000)];
    expect(levelsFor(later)['sse-dropped']).toBe('ok');
  });

  it('an old increase outside the 60 s does not raise attention', () => {
    const old = [point({ droppedDelta: 3 }, NOW - 90_000), point({ droppedDelta: 0 }, NOW)];
    expect(levelsFor(old)['sse-dropped']).toBe('ok');
  });

  it('a high accumulated total without a recent increase is ok', () => {
    const calm = [
      point({ droppedDelta: 0, droppedSlow: 500, droppedError: 40 }, NOW - 2000),
      point({ droppedDelta: 0, droppedSlow: 500, droppedError: 40 }, NOW),
    ];
    expect(levelsFor(calm)['sse-dropped']).toBe('ok');
  });

  it('a counter reset (no data at that point) raises nothing and is never negative', () => {
    const reset = [point({ droppedDelta: null }, NOW - 2000), point({ droppedDelta: null }, NOW)];
    expect(levelsFor(reset)['sse-dropped']).toBe('unknown');
    const mixed = [point({ droppedDelta: null }, NOW - 2000), point({ droppedDelta: 0 }, NOW)];
    expect(levelsFor(mixed)['sse-dropped']).toBe('ok');
  });

  it('is a presentation choice, with no rule in alerts.yml', () => {
    expect(THRESHOLDS.sseDroppedLastMinute.origin).toBe('presentation');
    expect(THRESHOLDS.sseDroppedLastMinute.source).toContain('no alert in alerts.yml');
    expect(THRESHOLDS.sseDroppedLastMinute.source).toContain('PublishErrors');
  });
});

describe('rejected SSE connections: the increase of the last minute decides, never the total', () => {
  it('a recent increase is attention and goes back to ok after 60 s', () => {
    const recent = [
      point({ rejectedDelta: 2, rejectedTotal: 9 }, NOW - 20_000),
      point({ rejectedDelta: 0, rejectedTotal: 9 }, NOW),
    ];
    expect(levelsFor(recent)['sse-rejected']).toBe('attention');
    const later = [...recent, point({ rejectedDelta: 0, rejectedTotal: 9 }, NOW + 41_000)];
    expect(levelsFor(later)['sse-rejected']).toBe('ok');
  });

  it('a high total without a recent increase is ok', () => {
    const calm = [
      point({ rejectedDelta: 0, rejectedTotal: 900 }, NOW - 2000),
      point({ rejectedDelta: 0, rejectedTotal: 900 }, NOW),
    ];
    expect(levelsFor(calm)['sse-rejected']).toBe('ok');
  });

  it('a counter reset raises nothing', () => {
    const reset = [point({ rejectedDelta: null }, NOW - 2000), point({ rejectedDelta: null }, NOW)];
    expect(levelsFor(reset)['sse-rejected']).toBe('unknown');
    const after = [point({ rejectedDelta: null }, NOW - 2000), point({ rejectedDelta: 0 }, NOW)];
    expect(levelsFor(after)['sse-rejected']).toBe('ok');
  });

  it('is a presentation choice, with no rule in alerts.yml', () => {
    expect(THRESHOLDS.sseRejectedLastMinute.origin).toBe('presentation');
    expect(THRESHOLDS.sseRejectedLastMinute.source).toContain('no alert in alerts.yml');
  });
});
