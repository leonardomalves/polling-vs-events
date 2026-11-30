/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.ts
 * @description Derives the dashboard indicators (rates, quantiles, ratios, gauges) from consecutive /metrics scrapes.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import {
  bucketCounts,
  histogramDelta,
  histogramQuantile,
  readHistogram,
  totalCount,
  type BucketCount,
  type Histogram,
} from './histogram';
import {
  gaugeValue,
  sumSamples,
  type Exposition,
  type LabelFilter,
  type Labels,
} from './prometheus';
import { RingBuffer } from './ringBuffer';

/** Routes that are not API traffic: scrapes, probes and the long-lived stream. */
export const EXCLUDED_ROUTES: readonly string[] = ['/metrics', '/healthz', '/readyz', '/stream'];

/**
 * Quantiles, error ratios and event ratios use a moving window of this length (1 minute), so that quiet
 * seconds still produce a value and a few slow requests do not swing the number.
 */
export const QUANTILE_WINDOW_MS = 60_000;
/** Window of the rate shown on the rate KPIs (queries and requests per second). */
export const RATE_WINDOW_MS = 10_000;
/** A quantile built from fewer observations than this is reported as "amostra insuficiente". */
export const MIN_QUANTILE_SAMPLES = 20;
/** Longest history the dashboard keeps and offers (15 minutes). */
export const MAX_HISTORY_MS = 15 * 60 * 1000;

export const INDICATOR_IDS = [
  'httpRps',
  'httpErrorPct',
  'httpP50',
  'httpP95',
  'dbReads',
  'dbWrites',
  'dbSnapshot',
  'dbPoll',
  'dbWriteKind',
  'dbOther',
  'httpSnapshot',
  'httpPoll',
  'httpResync',
  'httpWrite',
  'httpOther',
  'httpSamples',
  'dbSamples',
  'lagSamples',
  'dbP95',
  'eventsPublished',
  'eventsReceived',
  'eventsSent',
  'eventsFanout',
  'eventsGap',
  'sseLagP95',
  'publishErrorsDelta',
  'publishErrorsTotal',
  'droppedDelta',
  'droppedSlow',
  'droppedError',
  'droppedShutdown',
  'rejectedDelta',
  'rejectedTotal',
  'sseClients',
  'sseMax',
  'sseClientsPct',
  'replaySize',
  'replayMax',
  'replayFillPct',
  'replayFloor',
  'poolTotal',
  'poolIdle',
  'poolWaiting',
  'cpuPct',
  'memBytes',
  'startTime',
  'restarted',
  'replayReplayed',
  'replayReset',
  'subscriberUp',
] as const;

export type IndicatorId = (typeof INDICATOR_IDS)[number];

/** A scrape: the parsed exposition and the local time (ms) at which the response arrived. */
export interface Snapshot {
  t: number;
  exp: Exposition;
}

export interface TelemetryPoint {
  t: number;
  v: Readonly<Record<IndicatorId, number | null>>;
  /** Cumulative HTTP latency buckets (excluded routes removed); distributions diff two of these. */
  httpBuckets: Histogram | null;
}

export function isApiRoute(labels: Labels): boolean {
  const route = labels['route'];
  return route === undefined || !EXCLUDED_ROUTES.includes(route);
}

/** Per-second rate between two counter readings. Null on a counter reset, missing data or dt <= 0. */
export function rateOf(prev: number | null, cur: number | null, dtSeconds: number): number | null {
  if (prev === null || cur === null || !(dtSeconds > 0)) return null;
  const delta = cur - prev;
  if (delta < 0) return null; // the counter restarted; the interval is unknown, never negative
  return delta / dtSeconds;
}

/** Increase between two counter readings; null on reset or missing data. */
export function increaseOf(prev: number | null, cur: number | null): number | null {
  if (prev === null || cur === null) return null;
  const delta = cur - prev;
  return delta < 0 ? null : delta;
}

/** Capacity (points) that holds `windowMs` of history at the given collection interval. */
export function historyCapacity(intervalMs: number, windowMs: number = MAX_HISTORY_MS): number {
  return Math.ceil(windowMs / Math.max(1, intervalMs)) + 1;
}

export function createHistory(intervalMs: number): RingBuffer<TelemetryPoint> {
  return new RingBuffer<TelemetryPoint>(historyCapacity(intervalMs));
}

/** The oldest snapshot not older than `windowMs` before `nowT` (excluding the current one). */
export function pickReference(
  snapshots: readonly Snapshot[],
  nowT: number,
  windowMs: number = QUANTILE_WINDOW_MS,
): Snapshot | null {
  for (const snap of snapshots) {
    if (snap.t < nowT && snap.t >= nowT - windowMs) return snap;
  }
  return null;
}

function pct(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || !(denominator > 0)) return null;
  return (numerator / denominator) * 100;
}

const apiOnly: LabelFilter = isApiRoute;
const is5xx: LabelFilter = (l) => isApiRoute(l) && /^5\d\d$/.test(l['status'] ?? '');
const op =
  (name: string): LabelFilter =>
  (l) =>
    l['op'] === name;
const state =
  (name: string): LabelFilter =>
  (l) =>
    l['state'] === name;
const reason =
  (name: string): LabelFilter =>
  (l) =>
    l['reason'] === name;
const kindOf =
  (name: string, base: LabelFilter = () => true): LabelFilter =>
  (l) =>
    base(l) && l['kind'] === name;

export const REQUEST_KINDS = ['snapshot', 'poll', 'resync', 'write', 'other'] as const;
export type RequestKindLabel = (typeof REQUEST_KINDS)[number];

/**
 * Total of a counter family for one `kind` label. A series only exists after its first increment, so a
 * missing kind while the family has other series means zero; without the family (or the label, on an
 * older API) it stays null, never an invented zero.
 */
function kindTotal(
  exp: Exposition,
  metric: string,
  kind: string,
  base: LabelFilter = () => true,
): number | null {
  const family = sumSamples(exp, metric, (l) => base(l) && l['kind'] !== undefined);
  if (family === null) return null;
  return sumSamples(exp, metric, kindOf(kind, base)) ?? 0;
}
const result =
  (name: string): LabelFilter =>
  (l) =>
    l['result'] === name;

/** Sum of two readings where a missing one counts as zero; null only when both are missing. */
function addKnown(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}

interface Readings {
  startTime: number | null;
  httpKinds: Record<RequestKindLabel, number | null>;
  dbKinds: Record<RequestKindLabel, number | null>;
  httpTotal: number | null;
  http5xx: number | null;
  reads: number | null;
  writes: number | null;
  published: number | null;
  received: number | null;
  sent: number | null;
  publishErrors: number | null;
  /** Connections dropped for being slow or failing (`shutdown` is an expected end and stays out). */
  droppedBad: number | null;
  /** Connections refused for capacity (503). */
  rejected: number | null;
  cpu: number | null;
}

function readings(exp: Exposition): Readings {
  const httpTotal = sumSamples(exp, 'http_requests_total', apiOnly);
  const kinds = (metric: string, base: LabelFilter): Record<RequestKindLabel, number | null> => ({
    snapshot: kindTotal(exp, metric, 'snapshot', base),
    poll: kindTotal(exp, metric, 'poll', base),
    resync: kindTotal(exp, metric, 'resync', base),
    write: kindTotal(exp, metric, 'write', base),
    other: kindTotal(exp, metric, 'other', base),
  });
  return {
    startTime: gaugeValue(exp, 'process_start_time_seconds'),
    httpKinds: kinds('http_requests_total', apiOnly),
    dbKinds: kinds('db_queries_total', () => true),
    httpTotal,
    // a counter series only exists after its first increment: no 5xx series while responses exist means zero errors
    http5xx: sumSamples(exp, 'http_requests_total', is5xx) ?? (httpTotal === null ? null : 0),
    reads: sumSamples(exp, 'db_queries_total', op('read')),
    writes: sumSamples(exp, 'db_queries_total', op('write')),
    published: sumSamples(exp, 'events_published_total', result('ok')),
    received: sumSamples(exp, 'events_received_total', result('ok')),
    sent: sumSamples(exp, 'sse_events_sent_total'),
    publishErrors: sumSamples(exp, 'events_published_total', result('error')),
    droppedBad: addKnown(
      sumSamples(exp, 'sse_clients_dropped_total', reason('slow')),
      sumSamples(exp, 'sse_clients_dropped_total', reason('error')),
    ),
    rejected: sumSamples(exp, 'sse_connections_rejected_total'),
    cpu: gaugeValue(exp, 'process_cpu_seconds_total'),
  };
}

/**
 * Indicators for the scrape `cur`. `prev` is the previous scrape (rates and increases) and `ref`
 * the older scrape for quantiles and ratios (defaults to `prev`). Without `prev` only gauges exist.
 */
export function derivePoint(
  prev: Snapshot | null,
  cur: Snapshot,
  ref: Snapshot | null = prev,
): TelemetryPoint {
  const c = readings(cur.exp);
  const p = prev === null ? null : readings(prev.exp);
  const r = ref === null ? null : readings(ref.exp);
  const dt = prev === null ? 0 : (cur.t - prev.t) / 1000;
  const rate = (pick: (x: Readings) => number | null): number | null =>
    p === null ? null : rateOf(pick(p), pick(c), dt);

  const httpBuckets = readHistogram(cur.exp, 'http_request_duration_seconds', apiOnly);
  const httpWindow =
    ref === null
      ? null
      : histogramDelta(
          readHistogram(ref.exp, 'http_request_duration_seconds', apiOnly),
          httpBuckets,
        );
  const dbWindow =
    ref === null
      ? null
      : histogramDelta(
          readHistogram(ref.exp, 'db_query_duration_seconds'),
          readHistogram(cur.exp, 'db_query_duration_seconds'),
        );
  const lagWindow =
    ref === null
      ? null
      : histogramDelta(
          readHistogram(ref.exp, 'sse_event_lag_seconds'),
          readHistogram(cur.exp, 'sse_event_lag_seconds'),
        );

  const kindRate = (
    pick: (x: Readings) => Record<RequestKindLabel, number | null>,
    kind: RequestKindLabel,
  ): number | null => rate((x) => pick(x)[kind]);
  // restart: the process start time moved, or a counter that only grows went backwards
  const restarted =
    p === null
      ? null
      : (p.startTime !== null && c.startTime !== null && p.startTime !== c.startTime) ||
          [
            [p.httpTotal, c.httpTotal],
            [p.reads, c.reads],
            [p.writes, c.writes],
            [p.published, c.published],
            [p.received, c.received],
            [p.sent, c.sent],
          ].some(([a, b]) => a !== null && b !== null && (b as number) < (a as number))
        ? 1
        : 0;
  const sentInc = r === null ? null : increaseOf(r.sent, c.sent);
  const receivedInc = r === null ? null : increaseOf(r.received, c.received);
  const publishedInc = r === null ? null : increaseOf(r.published, c.published);
  const sseClients = gaugeValue(cur.exp, 'sse_clients_connected');
  const sseMax = gaugeValue(cur.exp, 'sse_max_connections');
  const replaySize = gaugeValue(cur.exp, 'sse_replay_buffer_size');
  const replayMax = gaugeValue(cur.exp, 'sse_replay_max_events');
  const cpuRate = rate((x) => x.cpu);

  const v: Record<IndicatorId, number | null> = {
    httpRps: rate((x) => x.httpTotal),
    httpErrorPct:
      r === null
        ? null
        : pct(increaseOf(r.http5xx, c.http5xx), increaseOf(r.httpTotal, c.httpTotal)),
    httpP50: histogramQuantile(httpWindow, 0.5),
    httpP95: histogramQuantile(httpWindow, 0.95),
    dbReads: rate((x) => x.reads),
    dbWrites: rate((x) => x.writes),
    dbSnapshot: kindRate((x) => x.dbKinds, 'snapshot'),
    dbPoll: kindRate((x) => x.dbKinds, 'poll'),
    dbWriteKind: kindRate((x) => x.dbKinds, 'write'),
    dbOther: kindRate((x) => x.dbKinds, 'other'),
    httpSnapshot: kindRate((x) => x.httpKinds, 'snapshot'),
    httpPoll: kindRate((x) => x.httpKinds, 'poll'),
    httpResync: kindRate((x) => x.httpKinds, 'resync'),
    httpWrite: kindRate((x) => x.httpKinds, 'write'),
    httpOther: kindRate((x) => x.httpKinds, 'other'),
    httpSamples: httpWindow === null ? null : totalCount(httpWindow),
    dbSamples: dbWindow === null ? null : totalCount(dbWindow),
    lagSamples: lagWindow === null ? null : totalCount(lagWindow),
    dbP95: histogramQuantile(dbWindow, 0.95),
    eventsPublished: rate((x) => x.published),
    eventsReceived: rate((x) => x.received),
    eventsSent: rate((x) => x.sent),
    eventsFanout:
      sentInc === null || receivedInc === null || !(receivedInc > 0) ? null : sentInc / receivedInc,
    eventsGap: publishedInc === null || receivedInc === null ? null : publishedInc - receivedInc,
    sseLagP95: histogramQuantile(lagWindow, 0.95),
    publishErrorsDelta: p === null ? null : increaseOf(p.publishErrors, c.publishErrors),
    publishErrorsTotal: c.publishErrors,
    // increase per scrape: a counter reset is "no data" for that point, never a negative number
    droppedDelta: p === null ? null : increaseOf(p.droppedBad, c.droppedBad),
    droppedSlow: sumSamples(cur.exp, 'sse_clients_dropped_total', reason('slow')),
    droppedError: sumSamples(cur.exp, 'sse_clients_dropped_total', reason('error')),
    droppedShutdown: sumSamples(cur.exp, 'sse_clients_dropped_total', reason('shutdown')),
    rejectedDelta: p === null ? null : increaseOf(p.rejected, c.rejected),
    rejectedTotal: sumSamples(cur.exp, 'sse_connections_rejected_total'),
    sseClients,
    sseMax,
    sseClientsPct: pct(sseClients, sseMax),
    replaySize,
    replayMax,
    replayFillPct: pct(replaySize, replayMax),
    replayFloor: gaugeValue(cur.exp, 'sse_replay_coverage_floor_id'),
    poolTotal: gaugeValue(cur.exp, 'db_pool_connections', state('total')),
    poolIdle: gaugeValue(cur.exp, 'db_pool_connections', state('idle')),
    poolWaiting: gaugeValue(cur.exp, 'db_pool_connections', state('waiting')),
    cpuPct: cpuRate === null ? null : cpuRate * 100,
    memBytes: gaugeValue(cur.exp, 'process_resident_memory_bytes'),
    startTime: c.startTime,
    restarted: restarted === null ? null : Number(restarted),
    replayReplayed: sumSamples(cur.exp, 'sse_replay_requests_total', result('replayed')),
    replayReset: sumSamples(cur.exp, 'sse_replay_requests_total', result('reset')),
    subscriberUp: gaugeValue(cur.exp, 'redis_subscriber_connected'),
  };
  return { t: cur.t, v, httpBuckets };
}

/** Values of one indicator for the points, in order. */
export function seriesOf(points: readonly TelemetryPoint[], id: IndicatorId): (number | null)[] {
  return points.map((pt) => pt.v[id]);
}

/** Points inside the last `rangeMs` before the newest point. */
export function windowPoints(points: readonly TelemetryPoint[], rangeMs: number): TelemetryPoint[] {
  const last = points[points.length - 1];
  if (last === undefined) return [];
  const from = last.t - rangeMs;
  return points.filter((pt) => pt.t >= from);
}

/** Sum of an increase indicator over the last `ms` (null when the window has no usable value). */
export function sumRecent(
  points: readonly TelemetryPoint[],
  id: IndicatorId,
  ms: number,
): number | null {
  const last = points[points.length - 1];
  if (last === undefined) return null;
  let total = 0;
  let any = false;
  for (const pt of points) {
    const value = pt.v[id];
    if (pt.t > last.t - ms && typeof value === 'number') {
      total += value;
      any = true;
    }
  }
  return any ? total : null;
}

export type Trend = 'up' | 'down' | 'flat';

export interface TrendInfo {
  direction: Trend;
  /** Relative change in percent between the recent and the previous average (null when undefined). */
  changePct: number | null;
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Compares the average of the last `size` usable values with the `size` before them.
 * Null when there are not enough values; "flat" within +/-5%.
 */
export function trendOf(values: readonly (number | null)[], size = 5): TrendInfo | null {
  const usable = values.filter((x): x is number => x !== null);
  if (usable.length < size * 2) return null;
  const recent = mean(usable.slice(-size));
  const before = mean(usable.slice(-size * 2, -size));
  if (before === 0) {
    return recent === 0
      ? { direction: 'flat', changePct: 0 }
      : { direction: 'up', changePct: null };
  }
  const change = ((recent - before) / Math.abs(before)) * 100;
  if (Math.abs(change) < 5) return { direction: 'flat', changePct: change };
  return { direction: change > 0 ? 'up' : 'down', changePct: change };
}

/** Distribution of HTTP latency over the points: the last cumulative histogram minus the first. */
export function latencyDistribution(points: readonly TelemetryPoint[]): BucketCount[] {
  const withBuckets = points.filter((pt) => pt.httpBuckets !== null);
  const first = withBuckets[0]?.httpBuckets ?? null;
  const last = withBuckets[withBuckets.length - 1]?.httpBuckets ?? null;
  if (withBuckets.length < 2) return [];
  return bucketCounts(histogramDelta(first, last));
}

/** Mean of an indicator over the last `ms` before the newest point (null when the window has no usable value). */
export function meanRecent(
  points: readonly TelemetryPoint[],
  id: IndicatorId,
  ms: number,
): number | null {
  const last = points[points.length - 1];
  if (last === undefined) return null;
  const values: number[] = [];
  for (const pt of points) {
    const value = pt.v[id];
    if (pt.t > last.t - ms && typeof value === 'number') values.push(value);
  }
  return values.length === 0 ? null : mean(values);
}
