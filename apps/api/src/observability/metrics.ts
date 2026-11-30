/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        metrics.ts
 * @description prom-client registry with the metric catalog of docs/06, section 3.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

/** Live objects the gauges read at scrape time; bound after construction to avoid import cycles. */
export interface MetricsRuntime {
  pool?: { totalCount: number; idleCount: number; waitingCount: number };
  buffer?: { size: number; coverageFloorId: number };
  gateway?: { size: number };
  subscriberConnected?: () => boolean;
}

export interface Metrics {
  registry: Registry;
  runtime: MetricsRuntime;
  httpRequests: Counter<'method' | 'route' | 'status' | 'kind'>;
  httpDuration: Histogram<'method' | 'route' | 'status' | 'kind'>;
  dbQueries: Counter<'op' | 'kind'>;
  dbQueryDuration: Histogram<'op'>;
  sseRejected: Counter;
  sseEventsSent: Counter;
  sseClientsDropped: Counter<'reason'>;
  sseReplayRequests: Counter<'result'>;
  sseEventLag: Histogram;
  eventsPublished: Counter<'result'>;
  eventsReceived: Counter<'result'>;
}

export function createMetrics(opts: {
  sseMaxConnections: number;
  sseReplayMaxEvents: number;
  collectDefaults?: boolean;
}): Metrics {
  const registry = new Registry();
  const runtime: MetricsRuntime = {};
  if (opts.collectDefaults !== false) collectDefaultMetrics({ register: registry });

  const httpBuckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
  const httpRequests = new Counter({
    name: 'http_requests_total',
    help: 'HTTP requests',
    labelNames: ['method', 'route', 'status', 'kind'] as const,
    registers: [registry],
  });
  const httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status', 'kind'] as const,
    buckets: httpBuckets,
    registers: [registry],
  });
  const dbQueries = new Counter({
    name: 'db_queries_total',
    help: 'Queries sent to Postgres by the repository (op: read/write; kind: snapshot/poll/write/other, resync is HTTP-only)',
    labelNames: ['op', 'kind'] as const,
    registers: [registry],
  });
  const dbQueryDuration = new Histogram({
    name: 'db_query_duration_seconds',
    help: 'Query duration as seen by the API',
    labelNames: ['op'] as const,
    buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });
  new Gauge({
    name: 'db_pool_connections',
    help: 'Postgres pool state',
    labelNames: ['state'] as const,
    registers: [registry],
    collect() {
      const p = runtime.pool;
      this.set({ state: 'total' }, p?.totalCount ?? 0);
      this.set({ state: 'idle' }, p?.idleCount ?? 0);
      this.set({ state: 'waiting' }, p?.waitingCount ?? 0);
    },
  });
  new Gauge({
    name: 'sse_clients_connected',
    help: 'Open SSE connections',
    registers: [registry],
    collect() {
      this.set(runtime.gateway?.size ?? 0);
    },
  });
  new Gauge({
    name: 'sse_max_connections',
    help: 'Configured SSE_MAX_CONNECTIONS',
    registers: [registry],
  }).set(opts.sseMaxConnections);
  const sseRejected = new Counter({
    name: 'sse_connections_rejected_total',
    help: 'SSE connections refused for capacity',
    registers: [registry],
  });
  const sseEventsSent = new Counter({
    name: 'sse_events_sent_total',
    help: 'ticket frames written (sum over connections)',
    registers: [registry],
  });
  const sseClientsDropped = new Counter({
    name: 'sse_clients_dropped_total',
    help: 'Connections closed by the server',
    labelNames: ['reason'] as const,
    registers: [registry],
  });
  const sseReplayRequests = new Counter({
    name: 'sse_replay_requests_total',
    help: 'SSE connections by replay result',
    labelNames: ['result'] as const,
    registers: [registry],
  });
  new Gauge({
    name: 'sse_replay_buffer_size',
    help: 'Events in the replay buffer',
    registers: [registry],
    collect() {
      this.set(runtime.buffer?.size ?? 0);
    },
  });
  new Gauge({
    name: 'sse_replay_max_events',
    help: 'Configured SSE_REPLAY_MAX_EVENTS',
    registers: [registry],
  }).set(opts.sseReplayMaxEvents);
  new Gauge({
    name: 'sse_replay_coverage_floor_id',
    help: 'Current coverageFloorId',
    registers: [registry],
    collect() {
      this.set(runtime.buffer?.coverageFloorId ?? 0);
    },
  });
  const sseEventLag = new Histogram({
    name: 'sse_event_lag_seconds',
    help: 'From emittedAt until the frame is written to the sockets',
    buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
    registers: [registry],
  });
  const eventsPublished = new Counter({
    name: 'events_published_total',
    help: 'PUBLISH results',
    labelNames: ['result'] as const,
    registers: [registry],
  });
  const eventsReceived = new Counter({
    name: 'events_received_total',
    help: 'Messages received from the channel',
    labelNames: ['result'] as const,
    registers: [registry],
  });
  new Gauge({
    name: 'redis_subscriber_connected',
    help: '1 if the subscription is active',
    registers: [registry],
    collect() {
      this.set(runtime.subscriberConnected?.() ? 1 : 0);
    },
  });

  // make the label series exist from the start so dashboards and tests see zeros, not gaps
  for (const [op, kind] of [
    ['read', 'snapshot'],
    ['read', 'poll'],
    ['read', 'other'],
    ['read', 'write'], // tickets.update_probe is a SELECT issued on behalf of a write
    ['write', 'write'],
  ] as const) {
    dbQueries.inc({ op, kind }, 0);
  }
  for (const reason of ['slow', 'error', 'shutdown']) sseClientsDropped.inc({ reason }, 0);
  for (const result of ['none', 'replayed', 'reset']) sseReplayRequests.inc({ result }, 0);
  for (const result of ['ok', 'error']) eventsPublished.inc({ result }, 0);
  for (const result of ['ok', 'invalid']) eventsReceived.inc({ result }, 0);
  sseRejected.inc(0);
  sseEventsSent.inc(0);

  return {
    registry,
    runtime,
    httpRequests,
    httpDuration,
    dbQueries,
    dbQueryDuration,
    sseRejected,
    sseEventsSent,
    sseClientsDropped,
    sseReplayRequests,
    sseEventLag,
    eventsPublished,
    eventsReceived,
  };
}
