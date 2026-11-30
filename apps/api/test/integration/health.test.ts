/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        health.test.ts
 * @description IT-011: /readyz reflects Postgres and Redis; /metrics exposes the whole catalog of docs/06 section 3.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetTickets, startApp, type TestApp } from '../helpers/stack.js';

let app: TestApp;

beforeEach(async () => {
  await resetTickets();
  app = await startApp();
});

afterEach(() => app.stop());

describe('health and metrics', () => {
  it('/healthz is 200 and does not touch dependencies', async () => {
    const before = await app.metric('db_queries_total', { op: 'read' });
    const res = await app.get('/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
    expect(await app.metric('db_queries_total', { op: 'read' })).toBe(before);
  });

  it('IT-011: /readyz is ok when Postgres and both Redis connections are up', async () => {
    const res = await app.get('/readyz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 'ok',
      checks: { postgres: 'up', redisPublisher: 'up', redisSubscriber: 'up' },
    });
  });

  it('IT-011: /readyz is 503 degraded when the Redis publisher is gone', async () => {
    app.rt.publisherClient.disconnect();
    const res = await app.get('/readyz');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      status: 'degraded',
      checks: { postgres: 'up', redisPublisher: 'down', redisSubscriber: 'up' },
    });
  });

  it('IT-011: /readyz is 503 and REST answers 503 dependency_unavailable when Postgres is unusable', async () => {
    await app.rt.pool.end();
    const ready = await app.get('/readyz');
    expect(ready.status).toBe(503);
    expect((await ready.json()).checks.postgres).toBe('down');

    const list = await app.get('/tickets');
    expect(list.status).toBe(503);
    expect(list.headers.get('content-type')).toContain('application/problem+json');
    const problem = await list.json();
    expect(problem.code).toBe('dependency_unavailable');
    expect(JSON.stringify(problem)).not.toMatch(/pool|SELECT|postgres/i); // nothing internal leaks
    expect((await app.post('/tickets', { title: 'x' })).status).toBe(503);
    expect((await app.get('/healthz')).status).toBe(200); // liveness stays up
  });

  it('IT-011: /metrics exposes every metric of the catalog with the documented type', async () => {
    await app.post('/tickets', { title: 'warm' });
    const res = await app.get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const text = await res.text();
    const expected: Record<string, string> = {
      http_requests_total: 'counter',
      http_request_duration_seconds: 'histogram',
      db_queries_total: 'counter',
      db_query_duration_seconds: 'histogram',
      db_pool_connections: 'gauge',
      sse_clients_connected: 'gauge',
      sse_max_connections: 'gauge',
      sse_connections_rejected_total: 'counter',
      sse_events_sent_total: 'counter',
      sse_clients_dropped_total: 'counter',
      sse_replay_requests_total: 'counter',
      sse_replay_buffer_size: 'gauge',
      sse_replay_max_events: 'gauge',
      sse_replay_coverage_floor_id: 'gauge',
      sse_event_lag_seconds: 'histogram',
      events_published_total: 'counter',
      events_received_total: 'counter',
      redis_subscriber_connected: 'gauge',
    };
    for (const [name, type] of Object.entries(expected)) {
      expect(text, name).toContain(`# TYPE ${name} ${type}`);
    }
    expect(text).toMatch(/^process_cpu_user_seconds_total /m);
    expect(text).toMatch(/^nodejs_eventloop_lag_seconds /m);
    // label sets from the catalog
    expect(text).toMatch(/db_pool_connections\{state="(total|idle|waiting)"\}/);
    expect(text).toMatch(/sse_clients_dropped_total\{reason="slow"\}/);
    expect(text).toMatch(/sse_replay_requests_total\{result="reset"\}/);
    expect(text).toMatch(
      /http_requests_total\{method="POST",route="\/tickets",status="201",kind="write"\} 1/,
    );
    expect(text).not.toMatch(/route="\/tickets\/[0-9a-f]{8}-/); // route pattern, not the real path
  });

  it('/metrics is 404 when METRICS_ENABLED=false', async () => {
    await app.stop();
    app = await startApp({ metricsEnabled: false });
    expect((await app.get('/metrics')).status).toBe(404);
  });

  it('gauges mirror the configuration', async () => {
    expect(await app.metric('sse_max_connections')).toBe(app.config.sseMaxConnections);
    expect(await app.metric('sse_replay_max_events')).toBe(app.config.sseReplayMaxEvents);
    expect(await app.metric('sse_replay_coverage_floor_id')).toBe(0);
  });
});
