/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.test.ts
 * @description Rates (counter reset safe), derived indicators, trends, windows and the latency distribution.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import metricsText from '../test/fixtures/metrics.txt?raw';
import { parseExposition } from './prometheus';
import {
  derivePoint,
  increaseOf,
  isApiRoute,
  latencyDistribution,
  meanRecent,
  pickReference,
  rateOf,
  seriesOf,
  sumRecent,
  trendOf,
  windowPoints,
  type Snapshot,
  type TelemetryPoint,
} from './telemetry';

function snap(t: number, text: string): Snapshot {
  return { t, exp: parseExposition(text) };
}

const T0 = 1_700_000_000_000;

/** A small, fully controlled exposition. */
function expo(o: {
  api?: number;
  err?: number;
  reads?: number;
  writes?: number;
  published?: number;
  cpu?: number;
  lagFast?: number;
  lagTotal?: number;
  httpFast?: number;
  httpTotal?: number;
  scrapes?: number;
  waiting?: number;
}): string {
  const api = o.api ?? 0;
  const err = o.err ?? 0;
  const lines = [
    `http_requests_total{method="GET",route="/tickets",status="200"} ${api}`,
    `http_requests_total{method="GET",route="/metrics",status="200"} ${o.scrapes ?? 0}`,
    `http_requests_total{method="GET",route="/stream",status="200"} 9`,
    `http_request_duration_seconds_bucket{le="0.1",route="/tickets"} ${o.httpFast ?? 0}`,
    `http_request_duration_seconds_bucket{le="+Inf",route="/tickets"} ${o.httpTotal ?? 0}`,
    `http_request_duration_seconds_bucket{le="0.1",route="/stream"} 0`,
    `http_request_duration_seconds_bucket{le="+Inf",route="/stream"} 500`,
    `db_queries_total{op="read"} ${o.reads ?? 0}`,
    `db_queries_total{op="write"} ${o.writes ?? 0}`,
    `events_published_total{result="ok"} ${o.published ?? 0}`,
    `process_cpu_seconds_total ${o.cpu ?? 0}`,
    `sse_event_lag_seconds_bucket{le="0.05"} ${o.lagFast ?? 0}`,
    `sse_event_lag_seconds_bucket{le="+Inf"} ${o.lagTotal ?? 0}`,
    `db_pool_connections{state="waiting"} ${o.waiting ?? 0}`,
    'sse_clients_connected 5',
    'sse_max_connections 10',
    'sse_replay_buffer_size 50',
    'sse_replay_max_events 100',
  ];
  if (err > 0) {
    lines.push(`http_requests_total{method="POST",route="/tickets",status="500"} ${err}`);
  }
  return lines.join('\n');
}

describe('rateOf and increaseOf', () => {
  it('divides the increase by the elapsed seconds', () => {
    expect(rateOf(100, 160, 30)).toBe(2);
    expect(rateOf(5, 5, 2)).toBe(0); // a real zero: the counter exists and did not move
  });

  it('is never negative: a counter reset yields no value', () => {
    expect(rateOf(500, 3, 2)).toBeNull();
    expect(increaseOf(500, 3)).toBeNull();
  });

  it('is null with missing readings or a non-positive interval', () => {
    expect(rateOf(null, 3, 2)).toBeNull();
    expect(rateOf(3, null, 2)).toBeNull();
    expect(rateOf(1, 2, 0)).toBeNull();
    expect(increaseOf(null, 1)).toBeNull();
    expect(increaseOf(1, 4)).toBe(3);
  });
});

describe('derivePoint', () => {
  it('computes rates over the interval and excludes /metrics, /healthz, /readyz and /stream', () => {
    const a = snap(T0, expo({ api: 100, scrapes: 10, reads: 50, writes: 10, published: 4 }));
    const b = snap(T0 + 2000, expo({ api: 120, scrapes: 30, reads: 60, writes: 14, published: 8 }));
    const p = derivePoint(a, b);
    expect(p.v.httpRps).toBe(10); // 20 requests in 2 s, scrapes ignored
    expect(p.v.dbReads).toBe(5);
    expect(p.v.dbWrites).toBe(2);
    expect(p.v.eventsPublished).toBe(2);
    expect(p.t).toBe(T0 + 2000);
  });

  it('has gauges but no rates on the first scrape (nothing is invented)', () => {
    const p = derivePoint(null, snap(T0, expo({ api: 5 })));
    expect(p.v.httpRps).toBeNull();
    expect(p.v.httpP95).toBeNull();
    expect(p.v.sseClients).toBe(5);
    expect(p.v.sseClientsPct).toBe(50);
    expect(p.v.replayFillPct).toBe(50);
  });

  it('computes CPU as a percentage of one core', () => {
    const p = derivePoint(snap(T0, expo({ cpu: 10 })), snap(T0 + 2000, expo({ cpu: 11 })));
    expect(p.v.cpuPct).toBe(50);
  });

  it('does not report a rate after a counter reset', () => {
    const p = derivePoint(
      snap(T0, expo({ api: 500, reads: 900 })),
      snap(T0 + 2000, expo({ api: 3, reads: 1 })),
    );
    expect(p.v.httpRps).toBeNull();
    expect(p.v.dbReads).toBeNull();
    expect(p.v.httpErrorPct).toBeNull();
  });

  it('computes the 5xx share of the responses; zero when responses exist without 5xx series', () => {
    const a = snap(T0, expo({ api: 100 }));
    const clean = derivePoint(a, snap(T0 + 2000, expo({ api: 200 })));
    expect(clean.v.httpErrorPct).toBe(0);
    const withErrors = derivePoint(
      snap(T0, expo({ api: 100, err: 1 })),
      snap(T0 + 2000, expo({ api: 190, err: 11 })),
    );
    // 100 responses in the window (90 ok + 10 errors), 10% of them 5xx
    expect(withErrors.v.httpErrorPct).toBeCloseTo(10, 5);
  });

  it('has no 5xx share without responses in the window', () => {
    const a = snap(T0, expo({ api: 100 }));
    expect(derivePoint(a, snap(T0 + 2000, expo({ api: 100 }))).v.httpErrorPct).toBeNull();
  });

  it('takes quantiles from the reference window and ignores /stream buckets', () => {
    const ref = snap(T0, expo({ httpFast: 0, httpTotal: 0, lagFast: 0, lagTotal: 0 }));
    const prev = snap(T0 + 8000, expo({ httpFast: 50, httpTotal: 50 }));
    const cur = snap(
      T0 + 10000,
      expo({ httpFast: 100, httpTotal: 100, lagFast: 10, lagTotal: 10 }),
    );
    const p = derivePoint(prev, cur, ref);
    expect(p.v.httpP95).toBeCloseTo(0.095, 6);
    expect(p.v.httpP50).toBeCloseTo(0.05, 6);
    expect(p.v.sseLagP95).toBeCloseTo(0.0475, 6);
    // with prev as reference there is nothing new between the last two scrapes
    expect(derivePoint(cur, cur).v.httpP95).toBeNull();
  });

  it('reads every indicator from the real /metrics fixture', () => {
    const a = snap(T0, metricsText);
    const p = derivePoint(a, snap(T0 + 2000, metricsText));
    expect(p.v.httpRps).toBe(0);
    expect(p.v.sseMax).toBe(10000);
    expect(p.v.poolWaiting).toBe(0);
    expect(p.v.poolTotal).toBe(1);
    expect(p.v.memBytes).toBeGreaterThan(1e6);
    expect(p.v.startTime).toBeGreaterThan(1e9);
    expect(p.v.restarted).toBe(0);
    expect(p.v.subscriberUp).toBe(1);
    expect(p.v.droppedSlow).toBe(0);
    expect(p.v.rejectedTotal).toBe(0);
    expect(p.v.publishErrorsTotal).toBe(0);
    expect(p.v.publishErrorsDelta).toBe(0);
    expect(p.httpBuckets?.bounds.at(-1)).toBe(Infinity);
  });

  it('keeps missing metrics as null, never 0', () => {
    const p = derivePoint(snap(T0, 'foo 1'), snap(T0 + 2000, 'foo 2'));
    expect(p.v.httpRps).toBeNull();
    expect(p.v.memBytes).toBeNull();
    expect(p.v.sseClientsPct).toBeNull();
  });
});

describe('isApiRoute and pickReference', () => {
  it('classifies routes', () => {
    expect(isApiRoute({ route: '/tickets' })).toBe(true);
    expect(isApiRoute({ route: '/metrics' })).toBe(false);
    expect(isApiRoute({ route: '/stream' })).toBe(false);
    expect(isApiRoute({})).toBe(true);
  });

  it('picks the oldest scrape inside the window, excluding the current one', () => {
    const list = [0, 4000, 8000, 12000].map((t) => snap(T0 + t, 'x 1'));
    expect(pickReference(list, T0 + 12000, 10000)?.t).toBe(T0 + 4000);
    expect(pickReference(list, T0 + 12000, 3000)).toBeNull();
  });

  it('is null when nothing qualifies', () => {
    expect(pickReference([], T0)).toBeNull();
    expect(pickReference([snap(T0, 'x 1')], T0)).toBeNull();
  });
});

function pointAt(
  t: number,
  partial: Partial<TelemetryPoint['v']>,
  buckets: TelemetryPoint['httpBuckets'] = null,
): TelemetryPoint {
  return { t, v: partial as TelemetryPoint['v'], httpBuckets: buckets };
}

describe('windows, sums and trends', () => {
  const pts = [0, 1000, 2000, 3000].map((i) =>
    pointAt(T0 + i, { httpRps: i / 1000, publishErrorsDelta: i === 2000 ? 2 : 0 }),
  );

  it('windowPoints keeps the points inside the range before the newest', () => {
    expect(windowPoints(pts, 1500).map((p) => p.t)).toEqual([T0 + 2000, T0 + 3000]);
    expect(windowPoints([], 1000)).toEqual([]);
  });

  it('seriesOf picks one indicator in order', () => {
    expect(seriesOf(pts, 'httpRps')).toEqual([0, 1, 2, 3]);
  });

  it('sumRecent adds the increases inside the window and is null without values', () => {
    expect(sumRecent(pts, 'publishErrorsDelta', 5000)).toBe(2);
    expect(sumRecent(pts, 'publishErrorsDelta', 500)).toBe(0);
    expect(sumRecent(pts, 'httpP95', 5000)).toBeNull();
    expect(sumRecent([], 'httpRps', 5000)).toBeNull();
  });

  it('trendOf compares recent and previous averages with a 5% dead band', () => {
    const up = [...Array(5).fill(10), ...Array(5).fill(20)] as number[];
    expect(trendOf(up)).toEqual({ direction: 'up', changePct: 100 });
    expect(trendOf([...up].reverse())).toEqual({ direction: 'down', changePct: -50 });
    expect(trendOf(Array(10).fill(10) as number[])?.direction).toBe('flat');
    expect(trendOf([...Array(5).fill(10), ...Array(5).fill(10.2)] as number[])?.direction).toBe(
      'flat',
    );
  });

  it('trendOf handles zero baselines, gaps and short series', () => {
    expect(trendOf([...Array(5).fill(0), ...Array(5).fill(3)] as number[])).toEqual({
      direction: 'up',
      changePct: null,
    });
    expect(trendOf(Array(10).fill(0) as number[])).toEqual({ direction: 'flat', changePct: 0 });
    expect(trendOf([1, 2, 3])).toBeNull();
    const gaps = [null, ...Array(10).fill(1), null] as (number | null)[];
    expect(trendOf(gaps)?.direction).toBe('flat');
  });
});

describe('latencyDistribution', () => {
  const bounds = [0.1, 1, Infinity];
  it('subtracts the first cumulative histogram from the last', () => {
    const pts = [
      pointAt(T0, {}, { bounds, cumulative: [10, 12, 12] }),
      pointAt(T0 + 2000, {}, null),
      pointAt(T0 + 4000, {}, { bounds, cumulative: [15, 18, 19] }),
    ];
    expect(latencyDistribution(pts).map((b) => b.count)).toEqual([5, 1, 1]);
  });

  it('is empty with fewer than two histograms or after a reset', () => {
    expect(latencyDistribution([pointAt(T0, {}, { bounds, cumulative: [1, 1, 1] })])).toEqual([]);
    const reset = [
      pointAt(T0, {}, { bounds, cumulative: [10, 12, 12] }),
      pointAt(T0 + 2000, {}, { bounds, cumulative: [1, 1, 1] }),
    ];
    expect(latencyDistribution(reset)).toEqual([]);
  });
});

/** An exposition with the `kind` label the API puts on queries and requests. */
function kinds(o: {
  snapshot?: number;
  poll?: number;
  write?: number;
  other?: number;
  start?: number;
  published?: number;
  received?: number;
  sent?: number;
  lag?: number;
  replayed?: number;
  reset?: number;
}): string {
  return [
    `process_start_time_seconds ${o.start ?? 1000}`,
    `http_requests_total{method="GET",route="/tickets",status="200",kind="snapshot"} ${o.snapshot ?? 0}`,
    `http_requests_total{method="GET",route="/tickets",status="200",kind="poll"} ${o.poll ?? 0}`,
    `http_requests_total{method="POST",route="/tickets",status="201",kind="write"} ${o.write ?? 0}`,
    `http_requests_total{method="GET",route="/metrics",status="200",kind="other"} 99`,
    `db_queries_total{op="read",kind="snapshot"} ${o.snapshot ?? 0}`,
    `db_queries_total{op="read",kind="poll"} ${o.poll ?? 0}`,
    `db_queries_total{op="write",kind="write"} ${o.write ?? 0}`,
    `db_queries_total{op="read",kind="other"} ${o.other ?? 0}`,
    `events_published_total{result="ok"} ${o.published ?? 0}`,
    `events_published_total{result="error"} 7`,
    `events_received_total{result="ok"} ${o.received ?? 0}`,
    `sse_events_sent_total ${o.sent ?? 0}`,
    `sse_event_lag_seconds_bucket{le="0.05"} ${o.lag ?? 0}`,
    `sse_event_lag_seconds_bucket{le="+Inf"} ${o.lag ?? 0}`,
    `sse_replay_requests_total{result="replayed"} ${o.replayed ?? 0}`,
    `sse_replay_requests_total{result="reset"} ${o.reset ?? 0}`,
  ].join('\n');
}

describe('rates by kind, as labelled by the API', () => {
  it('splits queries and requests by kind, without /metrics in the requests', () => {
    const a = snap(T0, kinds({ snapshot: 10, poll: 100, write: 20, other: 5 }));
    const b = snap(T0 + 2000, kinds({ snapshot: 14, poll: 300, write: 26, other: 6 }));
    const p = derivePoint(a, b);
    expect(p.v.dbSnapshot).toBe(2);
    expect(p.v.dbPoll).toBe(100);
    expect(p.v.dbWriteKind).toBe(3);
    expect(p.v.dbOther).toBe(0.5);
    expect(p.v.httpSnapshot).toBe(2);
    expect(p.v.httpPoll).toBe(100);
    expect(p.v.httpWrite).toBe(3);
    // the only "other" request is the /metrics scrape, which is not API traffic
    expect(p.v.httpOther).toBe(0);
  });

  it('a kind with no series yet is zero while the family has others, and null on an older API', () => {
    const withLabel = (text: string) => derivePoint(snap(T0, text), snap(T0 + 2000, text));
    expect(withLabel(kinds({})).v.httpResync).toBe(0);
    const old = 'http_requests_total{method="GET",route="/tickets",status="200"} 5';
    const p = derivePoint(snap(T0, old), snap(T0 + 2000, old));
    expect(p.v.httpPoll).toBeNull();
    expect(p.v.dbPoll).toBeNull();
    expect(p.v.httpRps).toBe(0);
  });
});

describe('windows, samples and integrity of the events', () => {
  it('counts the observations of the window and takes the lag quantile from the reference', () => {
    const ref = snap(T0, kinds({ lag: 100 }));
    const cur = snap(T0 + 60_000, kinds({ lag: 150 }));
    const p = derivePoint(ref, cur, ref);
    expect(p.v.lagSamples).toBe(50);
    expect(p.v.sseLagP95).toBeGreaterThan(0);
    expect(p.v.httpSamples).toBeNull();
  });

  it('computes the fan-out and the gap between published and received (errors do not count as published)', () => {
    const ref = snap(T0, kinds({ published: 100, received: 100, sent: 300 }));
    const ok = derivePoint(
      ref,
      snap(T0 + 60_000, kinds({ published: 160, received: 160, sent: 480 })),
      ref,
    );
    expect(ok.v.eventsFanout).toBe(3);
    expect(ok.v.eventsGap).toBe(0);
    const lost = derivePoint(
      ref,
      snap(T0 + 60_000, kinds({ published: 160, received: 150, sent: 450 })),
      ref,
    );
    expect(lost.v.eventsGap).toBe(10);
    expect(lost.v.eventsFanout).toBe(3);
    const idle = derivePoint(
      ref,
      snap(T0 + 60_000, kinds({ published: 100, received: 100, sent: 300 })),
      ref,
    );
    expect(idle.v.eventsFanout).toBeNull();
    expect(idle.v.eventsGap).toBe(0);
    expect(derivePoint(null, snap(T0, kinds({}))).v.eventsGap).toBeNull();
  });

  it('reads the since-start counters of the replay', () => {
    const p = derivePoint(null, snap(T0, kinds({ replayed: 99, reset: 1 })));
    expect(p.v.replayReplayed).toBe(99);
    expect(p.v.replayReset).toBe(1);
  });
});

describe('restarts', () => {
  it('flags a restart when the process start time moves or a counter goes backwards', () => {
    const before = snap(T0, kinds({ start: 1000, poll: 500 }));
    expect(
      derivePoint(before, snap(T0 + 2000, kinds({ start: 1000, poll: 520 }))).v.restarted,
    ).toBe(0);
    expect(
      derivePoint(before, snap(T0 + 2000, kinds({ start: 2000, poll: 520 }))).v.restarted,
    ).toBe(1);
    expect(derivePoint(before, snap(T0 + 2000, kinds({ start: 1000, poll: 5 }))).v.restarted).toBe(
      1,
    );
    expect(
      derivePoint(
        snap(T0, kinds({ start: 1000, published: 50 })),
        snap(T0 + 2000, kinds({ start: 1000, published: 3 })),
      ).v.restarted,
    ).toBe(1);
    expect(derivePoint(null, before).v.restarted).toBeNull();
  });
});

describe('meanRecent', () => {
  const at = (t: number, v: number | null): TelemetryPoint => ({
    t,
    v: { dbReads: v } as unknown as TelemetryPoint['v'],
    httpBuckets: null,
  });

  it('averages the usable values of the last window and ignores gaps', () => {
    const points = [at(T0, 100), at(T0 + 5000, 10), at(T0 + 8000, null), at(T0 + 12_000, 20)];
    expect(meanRecent(points, 'dbReads', 10_000)).toBe(15);
    expect(meanRecent(points, 'dbReads', 60_000)).toBe((100 + 10 + 20) / 3);
  });

  it('is null without points or without a usable value in the window', () => {
    expect(meanRecent([], 'dbReads', 10_000)).toBeNull();
    expect(meanRecent([at(T0, null)], 'dbReads', 10_000)).toBeNull();
  });
});

describe('dropped connections per scrape', () => {
  const drops = (slow: number, error: number, shutdown = 0): string =>
    [
      ...metricsText
        .split(String.fromCharCode(10))
        .filter((l) => !l.startsWith('sse_clients_dropped_total')),
      `sse_clients_dropped_total{reason="slow"} ${slow}`,
      `sse_clients_dropped_total{reason="error"} ${error}`,
      `sse_clients_dropped_total{reason="shutdown"} ${shutdown}`,
    ].join(String.fromCharCode(10));

  it('is the increase of slow plus error between scrapes; shutdown stays out', () => {
    const a = snap(T0, drops(2, 0, 0));
    expect(derivePoint(a, snap(T0 + 2000, drops(2, 0, 5))).v.droppedDelta).toBe(0);
    expect(derivePoint(a, snap(T0 + 2000, drops(3, 1, 5))).v.droppedDelta).toBe(2);
    expect(derivePoint(null, a).v.droppedDelta).toBeNull();
  });

  it('a counter reset is no data, never a negative number', () => {
    const a = snap(T0, drops(9, 4));
    expect(derivePoint(a, snap(T0 + 2000, drops(0, 0))).v.droppedDelta).toBeNull();
  });
});

describe('rejected connections per scrape', () => {
  const rej = (n: number): string =>
    [
      ...metricsText
        .split(String.fromCharCode(10))
        .filter((l) => !l.startsWith('sse_connections_rejected_total')),
      `sse_connections_rejected_total ${n}`,
    ].join(String.fromCharCode(10));

  it('is the increase between scrapes, and a counter reset is no data, never negative', () => {
    const a = snap(T0, rej(4));
    expect(derivePoint(a, snap(T0 + 2000, rej(4))).v.rejectedDelta).toBe(0);
    expect(derivePoint(a, snap(T0 + 2000, rej(7))).v.rejectedDelta).toBe(3);
    expect(derivePoint(a, snap(T0 + 2000, rej(0))).v.rejectedDelta).toBeNull();
    expect(derivePoint(null, a).v.rejectedDelta).toBeNull();
  });
});
