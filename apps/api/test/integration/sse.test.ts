/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sse.test.ts
 * @description IT-006..IT-010, IT-013, ST-006, ST-009: SSE replay, reset, gap, capacity, slow client, heartbeat, shutdown.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import net from 'node:net';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../../src/config.js';
import { makeEvent, makeTicket } from '../fixtures/factories.js';
import { SseClient } from '../helpers/sseClient.js';
import {
  readMetric,
  resetTickets,
  startApp,
  testRedis,
  waitUntil,
  withAdmin,
  type TestApp,
} from '../helpers/stack.js';

let app: TestApp | undefined;
let redis: Redis | undefined;
const clients: SseClient[] = [];

async function boot(overrides: Partial<Config> = {}, seedTickets = 0): Promise<TestApp> {
  await resetTickets();
  if (seedTickets > 0) {
    await withAdmin((c) =>
      c.query("INSERT INTO tickets (title) SELECT 'seed ' || g FROM generate_series(1, $1) g", [
        seedTickets,
      ]),
    );
  }
  app = await startApp(overrides);
  return app;
}

async function open(path: string, headers: Record<string, string> = {}): Promise<SseClient> {
  if (!app) throw new Error('app not started');
  const c = await SseClient.connect(app.baseUrl + path, { headers });
  clients.push(c);
  return c;
}

async function create(title = 'T'): Promise<{ id: string; changeSeq: number }> {
  if (!app) throw new Error('app not started');
  const res = await app.post('/tickets', { title });
  expect(res.status).toBe(201);
  return res.json();
}

const ids = (frames: Array<{ id?: string }>) => frames.map((f) => Number(f.id));

beforeEach(() => {
  clients.length = 0;
});

afterEach(async () => {
  for (const c of clients) c.close();
  redis?.disconnect();
  redis = undefined;
  await app?.stop();
  app = undefined;
});

describe('stream basics', () => {
  it('sends retry then ready, with the documented headers and request id', async () => {
    await boot();
    const s = await open('/stream', { origin: 'http://localhost:8090' });
    expect(s.status).toBe(200);
    expect(s.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(s.headers['cache-control']).toBe('no-cache, no-transform');
    expect(s.headers['x-accel-buffering']).toBe('no');
    expect(s.headers['x-request-id']).toBeTruthy();
    expect(s.headers['access-control-allow-origin']).toBe('http://localhost:8090'); // copied through hijack
    const retry = await s.next();
    expect(retry.retry).toBe('250');
    const ready = await s.nextEvent('ready');
    expect(JSON.parse(ready.data ?? '')).toEqual({ replay: 'none', replayed: 0, floor: 0 });
    expect(await app?.metric('sse_replay_requests_total', { result: 'none' })).toBe(1);
    expect(await app?.metric('sse_clients_connected')).toBe(1);
    // hijacked responses are counted exactly once
    expect(await app?.metric('http_requests_total', { route: '/stream', status: '200' })).toBe(1);
  });

  it('delivers live events to every connected client, in order, with id = changeSeq', async () => {
    await boot();
    const a = await open('/stream?lastEventId=0');
    const b = await open('/stream?lastEventId=0');
    await a.nextEvent('ready');
    await b.nextEvent('ready');
    const t1 = await create('one');
    const t2 = await create('two');
    for (const c of [a, b]) {
      const frames = await c.untilTickets(2);
      expect(ids(frames)).toEqual([t1.changeSeq, t2.changeSeq]);
      const e = JSON.parse(frames[0]?.data ?? '');
      expect(e).toMatchObject({
        id: t1.changeSeq,
        type: 'ticket.created',
        ticket: { title: 'one' },
      });
    }
    expect(await app?.metric('sse_events_sent_total')).toBe(4);
    expect(await app?.metric('events_received_total', { result: 'ok' })).toBe(2);
    const lag = await app?.metric('sse_event_lag_seconds_count');
    expect(lag).toBe(2);
  });

  it('closed clients are removed and the gauge goes back down', async () => {
    await boot();
    const a = await open('/stream');
    await a.nextEvent('ready');
    expect(app?.rt.gateway.size).toBe(1);
    a.close();
    await waitUntil(() => app?.rt.gateway.size === 0);
    expect(await app?.metric('sse_clients_connected')).toBe(0);
  });

  it('sends heartbeat comments', async () => {
    await boot({ sseHeartbeatSeconds: 1 });
    const s = await open('/stream');
    await s.nextEvent('ready');
    const hb = await s.next(3500);
    expect(hb.comment).toBe('hb');
    expect(hb.id).toBeUndefined();
  });
});

describe('replay by Last-Event-ID (IT-006, IT-007)', () => {
  it('IT-006: reconnecting with Last-Event-ID resends exactly the missed events (overlap 0)', async () => {
    await boot({ sseReplayOverlap: 0 });
    const first = await open('/stream?lastEventId=0');
    await first.nextEvent('ready');
    const t1 = await create('1');
    const t2 = await create('2');
    const t3 = await create('3');
    const seen = await first.untilTickets(3);
    expect(ids(seen)).toEqual([t1.changeSeq, t2.changeSeq, t3.changeSeq]);
    first.close();

    const t4 = await create('4'); // missed while disconnected
    const t5 = await create('5');
    await waitUntil(() => (app?.rt.buffer.size ?? 0) === 5);

    const again = await open('/stream', { 'last-event-id': String(t3.changeSeq) });
    const ready = await again.nextEvent('ready');
    expect(JSON.parse(ready.data ?? '')).toEqual({ replay: 'replayed', replayed: 2, floor: 0 });
    expect(ids(await again.untilTickets(2))).toEqual([t4.changeSeq, t5.changeSeq]);
    expect(await app?.metric('sse_replay_requests_total', { result: 'replayed' })).toBe(2); // both connections sent a cursor
  });

  it('IT-006: with the default overlap the replay is a superset; duplicates are by design', async () => {
    await boot();
    const ts = [] as Array<{ changeSeq: number }>;
    for (let i = 0; i < 4; i++) ts.push(await create(String(i)));
    await waitUntil(() => (app?.rt.buffer.size ?? 0) === 4);
    const s = await open('/stream', { 'last-event-id': String(ts[1]?.changeSeq) });
    const ready = await s.nextEvent('ready');
    expect(JSON.parse(ready.data ?? '').replayed).toBe(4); // ids > lastId - 50
    expect(ids(await s.untilTickets(4))).toEqual(ts.map((t) => t.changeSeq));
  });

  it('the Last-Event-ID header takes precedence over lastEventId', async () => {
    await boot({ sseReplayOverlap: 0 });
    for (let i = 0; i < 3; i++) await create(String(i));
    await waitUntil(() => (app?.rt.buffer.size ?? 0) === 3);
    const s = await open('/stream?lastEventId=0', { 'last-event-id': '2' });
    const ready = await s.nextEvent('ready');
    expect(JSON.parse(ready.data ?? '').replayed).toBe(1);
  });

  it('a replayed event and the live ones that follow arrive in order without gaps', async () => {
    await boot({ sseReplayOverlap: 0 });
    const t1 = await create('1');
    await waitUntil(() => (app?.rt.buffer.size ?? 0) === 1);
    const s = await open('/stream?lastEventId=0');
    const t2 = await create('2');
    expect(ids(await s.untilTickets(2))).toEqual([t1.changeSeq, t2.changeSeq]);
  });

  it('IT-007: a cursor below the coverage floor gets reset (without id), a covered one gets replay', async () => {
    await boot({}, 5); // 5 tickets exist before boot: floor starts at 5
    expect(app?.rt.buffer.coverageFloorId).toBe(5);
    const stale = await open('/stream?lastEventId=2');
    const retry = await stale.next();
    expect(retry.retry).toBeDefined();
    const reset = await stale.next();
    expect(reset.event).toBe('reset');
    expect(reset.id).toBeUndefined();
    expect(stale.lastEventId).toBeUndefined();
    expect(JSON.parse(reset.data ?? '')).toEqual({ reason: 'below_coverage_floor', cursor: 5 });
    expect(await app?.metric('sse_replay_requests_total', { result: 'reset' })).toBe(1);

    const covered = await open('/stream?lastEventId=5');
    const ready = await covered.nextEvent('ready');
    expect(JSON.parse(ready.data ?? '').replay).toBe('replayed');
  });

  it('IT-007: raising the floor at runtime makes older cursors reset', async () => {
    await boot();
    expect(app?.rt.buffer.coverageFloorId).toBe(0);
    for (let i = 1; i <= 3; i++) app?.rt.buffer.push(makeEvent(i, { emittedAt: Date.now() }));
    app?.rt.buffer.raiseFloor(2);
    const s = await open('/stream?lastEventId=1');
    await s.next();
    expect((await s.next()).event).toBe('reset');
  });
});

describe('subscription gap (IT-008)', () => {
  it('after the subscriber connection dies: floor raised, clients get reset, live delivery resumes', async () => {
    await boot();
    const s = await open('/stream?lastEventId=0');
    await s.nextEvent('ready');
    await create('before');
    await s.nextEvent('ticket');
    expect(await app?.metric('redis_subscriber_connected')).toBe(1);

    redis = testRedis();
    await redis.call('CLIENT', 'KILL', 'TYPE', 'pubsub');

    const reset = await s.nextEvent('reset', 8000);
    const payload = JSON.parse(reset.data ?? '');
    expect(payload.reason).toBe('subscriber_gap');
    expect(reset.id).toBeUndefined();
    const cursor = (await (await app!.get('/tickets')).json()).cursor as number;
    expect(payload.cursor).toBe(cursor);
    expect(app?.rt.buffer.coverageFloorId).toBe(cursor);
    await waitUntil(async () => (await app?.metric('redis_subscriber_connected')) === 1);

    // a cursor from before the gap can no longer be replayed
    const old = await open('/stream?lastEventId=0');
    await old.next();
    expect((await old.next()).event).toBe('reset');

    // and the new subscription delivers
    const after = await create('after');
    const live = await s.nextEvent('ticket');
    expect(Number(live.id)).toBe(after.changeSeq);
  });
});

describe('malformed channel messages (IT-013)', () => {
  it('are dropped and counted, and the subscriber keeps working', async () => {
    await boot();
    const s = await open('/stream?lastEventId=0');
    await s.nextEvent('ready');
    redis = testRedis();
    await redis.publish(app!.channel, 'not json at all');
    await redis.publish(app!.channel, JSON.stringify({ id: 1, type: 'ticket.created' }));
    await redis.publish(
      app!.channel,
      JSON.stringify({
        ...makeEvent(1),
        ticket: { ...makeTicket({ changeSeq: 1 }), status: 'weird' },
      }),
    );
    await waitUntil(
      async () => (await app!.metric('events_received_total', { result: 'invalid' })) === 3,
    );
    expect(await app?.metric('redis_subscriber_connected')).toBe(1);
    const t = await create('valid');
    const frame = await s.nextEvent('ticket');
    expect(Number(frame.id)).toBe(t.changeSeq);
    expect(s.frames.filter((f) => f.event === 'ticket')).toHaveLength(1); // no garbage reached clients
  });
});

describe('capacity and slow clients (IT-009, IT-010, ST-006, ST-009)', () => {
  it('IT-009: above SSE_MAX_CONNECTIONS the answer is 503 with Retry-After; the others keep working', async () => {
    await boot({ sseMaxConnections: 2 });
    const a = await open('/stream?lastEventId=0');
    const b = await open('/stream?lastEventId=0');
    await a.nextEvent('ready');
    await b.nextEvent('ready');

    const c = await open('/stream');
    expect(c.status).toBe(503);
    expect(c.headers['retry-after']).toBe('5');
    expect(c.headers['content-type']).toContain('application/problem+json');
    const problem = JSON.parse(await c.body());
    expect(problem).toMatchObject({ code: 'sse_capacity_exceeded', status: 503 });
    expect(await app?.metric('sse_connections_rejected_total')).toBe(1);
    expect(await app?.metric('sse_clients_connected')).toBe(2);
    expect(await app?.metric('sse_max_connections')).toBe(2);

    // ST-006: a saturated gateway does not affect liveness or the REST API
    expect((await app!.get('/healthz')).status).toBe(200);
    await create('still works');
    await a.nextEvent('ticket');
    await b.nextEvent('ticket');

    // releasing a slot admits a new client
    a.close();
    await waitUntil(() => app?.rt.gateway.size === 1);
    const d = await open('/stream');
    expect(d.status).toBe(200);
  });

  it('IT-010: a client that stops reading is dropped (slow) while healthy clients continue', async () => {
    await boot(); // default SSE_MAX_BUFFERED_BYTES (1 MiB)
    const healthy = await open('/stream?lastEventId=0');
    await healthy.nextEvent('ready');

    const url = new URL(app!.baseUrl);
    const slow = net.connect(Number(url.port), url.hostname);
    await new Promise<void>((resolve) => slow.once('connect', () => resolve()));
    slow.write(
      `GET /stream?lastEventId=0 HTTP/1.1\r\nHost: ${url.host}\r\nAccept: text/event-stream\r\n\r\n`,
    );
    await waitUntil(() => app?.rt.gateway.size === 2);
    slow.pause(); // never reads again: kernel buffers fill, then the server-side buffer grows

    const big = 'x'.repeat(600_000);
    let n = 0;
    while ((await app!.metric('sse_clients_dropped_total', { reason: 'slow' })) === 0 && n < 400) {
      const e = makeEvent(1_000 + n, {
        emittedAt: Date.now(),
        ticket: makeTicket({ changeSeq: 1_000 + n, description: big }),
      });
      app!.rt.gateway.broadcast(e);
      n++;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(await app?.metric('sse_clients_dropped_total', { reason: 'slow' })).toBe(1);
    expect(app?.rt.gateway.size).toBe(1);
    slow.destroy();

    // the healthy client is still connected and still served
    const t = await create('after drop');
    const tickets = await healthy.untilTickets(n + 1, 10_000);
    expect(Number(tickets.at(-1)?.id)).toBe(t.changeSeq);
  }, 60_000);

  it('ST-009: invalid cursors are 400 invalid_cursor, never a stream', async () => {
    await boot();
    for (const [path, headers] of [
      ['/stream', { 'last-event-id': 'abc' }],
      ['/stream?lastEventId=-1', {}],
      ['/stream?lastEventId=', {}],
      ['/stream?lastEventId=1;DROP', {}],
      ['/stream?lastEventId=900', { 'last-event-id': '1.5' }],
    ] as const) {
      const c = await open(path, { ...headers });
      expect(c.status, path).toBe(400);
      expect(JSON.parse(await c.body()).code).toBe('invalid_cursor');
    }
    expect(app?.rt.gateway.size).toBe(0);
  });
});

describe('graceful shutdown', () => {
  it('ends open streams, counts them as shutdown drops and refuses new connections meanwhile', async () => {
    await boot({ shutdownGraceSeconds: 0 });
    const a = await open('/stream');
    await a.nextEvent('ready');
    const gateway = app!.rt.gateway;
    const stopping = app!.stop();
    await a.waitEnded(5000);
    await stopping;
    expect(gateway.size).toBe(0);
    expect(gateway.isClosing).toBe(true);
    const text = await app!.rt.metrics.registry.metrics();
    expect(readMetric(text, 'sse_clients_dropped_total', { reason: 'shutdown' })).toBe(1);
    app = undefined;
  });

  it('waits for the grace period or for the last client to leave', async () => {
    await boot({ shutdownGraceSeconds: 5 });
    const a = await open('/stream');
    await a.nextEvent('ready');
    const started = Date.now();
    const stopping = app!.stop();
    await waitUntil(() => app!.rt.gateway.isClosing);
    a.close(); // the client leaves before the deadline
    await stopping;
    expect(Date.now() - started).toBeLessThan(4000);
    app = undefined;
  });
});
