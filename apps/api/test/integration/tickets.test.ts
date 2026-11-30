/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        tickets.test.ts
 * @description IT-001..IT-004, IT-014 and ST-001/003/005: ticket REST behavior against real Postgres and Redis.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetTickets, startApp, testRedis, type TestApp } from '../helpers/stack.js';

let app: TestApp;
let redis: Redis | undefined;

beforeEach(async () => {
  await resetTickets();
  app = await startApp();
});

afterEach(async () => {
  redis?.disconnect();
  redis = undefined;
  await app.stop();
});

async function create(body: Record<string, unknown> = { title: 'T' }) {
  const res = await app.post('/tickets', body);
  expect(res.status).toBe(201);
  return (await res.json()) as {
    id: string;
    version: number;
    changeSeq: number;
    status: string;
    updatedAt: string;
    createdAt: string;
  };
}

describe('POST /tickets', () => {
  it('IT-001: stores, answers 201 with Location and publishes ticket.created', async () => {
    redis = testRedis();
    const received: string[] = [];
    redis.on('message', (_c, m) => received.push(m));
    await redis.subscribe(app.channel);

    const res = await app.post('/tickets', { title: 'Falha no login', priority: 'high' });
    expect(res.status).toBe(201);
    const ticket = await res.json();
    expect(res.headers.get('location')).toBe(`/tickets/${ticket.id}`);
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(ticket).toMatchObject({
      title: 'Falha no login',
      description: '',
      status: 'open',
      priority: 'high',
      version: 1,
      changeSeq: 1,
    });

    await expect.poll(() => received.length, { timeout: 3000 }).toBe(1);
    const event = JSON.parse(received[0] ?? '');
    expect(event).toMatchObject({ id: ticket.changeSeq, type: 'ticket.created', ticket });
    expect(typeof event.emittedAt).toBe('number');
    expect(await app.metric('events_published_total', { result: 'ok' })).toBe(1);
  });

  it('answers 201 even when the publication fails, counting the error (RN: commit stands)', async () => {
    app.rt.publisherClient.disconnect();
    const res = await app.post('/tickets', { title: 'sem redis' });
    expect(res.status).toBe(201);
    expect(await app.metric('events_published_total', { result: 'error' })).toBe(1);
    const fetched = await app.get(`/tickets/${((await res.json()) as { id: string }).id}`);
    expect(fetched.status).toBe(200);
  });
});

describe('PATCH /tickets/:id', () => {
  it('IT-002: increments version, renews changeSeq and updatedAt, publishes ticket.updated', async () => {
    const t = await create({ title: 'a' });
    redis = testRedis();
    const received: string[] = [];
    redis.on('message', (_c, m) => received.push(m));
    await redis.subscribe(app.channel);

    const res = await app.patch(`/tickets/${t.id}`, { priority: 'high', description: 'x' });
    expect(res.status).toBe(200);
    const u = await res.json();
    expect(u.version).toBe(t.version + 1);
    expect(u.changeSeq).toBeGreaterThan(t.changeSeq);
    expect(Date.parse(u.updatedAt)).toBeGreaterThanOrEqual(Date.parse(t.updatedAt));
    expect(u.createdAt).toBe(t.createdAt);
    expect(u).toMatchObject({ priority: 'high', description: 'x', title: 'a' });

    await expect.poll(() => received.length, { timeout: 3000 }).toBe(1);
    expect(JSON.parse(received[0] ?? '')).toMatchObject({
      type: 'ticket.updated',
      id: u.changeSeq,
    });
  });

  it('IT-002: 404 for an unknown id, with and without a status change', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    for (const body of [{ priority: 'low' }, { status: 'closed' }]) {
      const res = await app.patch(`/tickets/${id}`, body);
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect((await res.json()).code).toBe('not_found');
    }
    expect((await app.get(`/tickets/${id}`)).status).toBe(404);
  });

  it('IT-002: 409 invalid_transition leaves the ticket untouched', async () => {
    const t = await create({ title: 'x', status: 'closed' });
    const res = await app.patch(`/tickets/${t.id}`, { status: 'open' });
    expect(res.status).toBe(409);
    const problem = await res.json();
    expect(problem).toMatchObject({ code: 'invalid_transition', status: 409 });
    expect(problem.detail).toContain('closed');
    const after = await (await app.get(`/tickets/${t.id}`)).json();
    expect(after.version).toBe(t.version);
    expect(after.status).toBe('closed');
  });

  it('walks a valid status path and accepts the same status as a non-transition', async () => {
    const t = await create();
    for (const status of ['in_progress', 'resolved', 'open', 'in_progress', 'closed']) {
      const res = await app.patch(`/tickets/${t.id}`, { status });
      expect(res.status, status).toBe(200);
    }
    const same = await app.patch(`/tickets/${t.id}`, { status: 'closed', priority: 'low' });
    expect(same.status).toBe(200);
  });

  it('IT-014: expectedVersion mismatch is 409 version_conflict, match is 200', async () => {
    const t = await create();
    const stale = await app.patch(`/tickets/${t.id}`, { priority: 'low', expectedVersion: 5 });
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe('version_conflict');

    const staleWithStatus = await app.patch(`/tickets/${t.id}`, {
      status: 'in_progress',
      expectedVersion: 5,
    });
    expect(staleWithStatus.status).toBe(409);
    expect((await staleWithStatus.json()).code).toBe('version_conflict');

    const ok = await app.patch(`/tickets/${t.id}`, { priority: 'low', expectedVersion: 1 });
    expect(ok.status).toBe(200);
    expect((await ok.json()).version).toBe(2);

    const again = await app.patch(`/tickets/${t.id}`, { priority: 'high', expectedVersion: 1 });
    expect(again.status).toBe(409); // now stale
  });

  it('serializes concurrent updates: every one is applied, versions are unique', async () => {
    const t = await create();
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => app.patch(`/tickets/${t.id}`, { description: `d${i}` })),
    );
    const versions = (await Promise.all(results.map((r) => r.json()))).map(
      (b) => b.version as number,
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(new Set(versions).size).toBe(10);
    expect(Math.max(...versions)).toBe(11);
  });
});

describe('GET /tickets', () => {
  it('IT-004: snapshot returns the latest items ascending with the cursor; empty gives cursor 0', async () => {
    const empty = await (await app.get('/tickets')).json();
    expect(empty).toEqual({ items: [], cursor: 0, hasMore: false });

    for (let i = 1; i <= 5; i++) await create({ title: `t${i}` });
    const snap = await (await app.get('/tickets?limit=3')).json();
    expect(snap.items.map((x: { title: string }) => x.title)).toEqual(['t3', 't4', 't5']);
    expect(snap.cursor).toBe(5);
    expect(snap.hasMore).toBe(false);
  });

  it('IT-003: since returns only newer changes, in order, with correct hasMore and cursor', async () => {
    for (let i = 1; i <= 5; i++) await create({ title: `t${i}` });
    const p1 = await (await app.get('/tickets?since=0&limit=2')).json();
    expect(p1.items.map((x: { changeSeq: number }) => x.changeSeq)).toEqual([1, 2]);
    expect(p1).toMatchObject({ cursor: 2, hasMore: true });
    const p2 = await (await app.get(`/tickets?since=${p1.cursor}&limit=2`)).json();
    expect(p2.items.map((x: { changeSeq: number }) => x.changeSeq)).toEqual([3, 4]);
    expect(p2).toMatchObject({ cursor: 4, hasMore: true });
    const p3 = await (await app.get(`/tickets?since=${p2.cursor}&limit=2`)).json();
    expect(p3.items.map((x: { changeSeq: number }) => x.changeSeq)).toEqual([5]);
    expect(p3).toMatchObject({ cursor: 5, hasMore: false });
    const none = await (await app.get('/tickets?since=5')).json();
    expect(none).toEqual({ items: [], cursor: 5, hasMore: false });
    const ahead = await (await app.get('/tickets?since=999')).json();
    expect(ahead).toEqual({ items: [], cursor: 999, hasMore: false });
  });

  it('IT-003: an update moves the ticket to the end of the change order', async () => {
    const a = await create({ title: 'a' });
    await create({ title: 'b' });
    await app.patch(`/tickets/${a.id}`, { priority: 'high' });
    const page = await (await app.get('/tickets?since=0')).json();
    expect(page.items.map((x: { title: string }) => x.title)).toEqual(['b', 'a']);
    expect(page.items[1].version).toBe(2);
  });

  it('exactly limit rows left means hasMore=false (the limit+1 probe row)', async () => {
    for (let i = 1; i <= 3; i++) await create();
    const page = await (await app.get('/tickets?since=0&limit=3')).json();
    expect(page.items).toHaveLength(3);
    expect(page.hasMore).toBe(false);
  });
});

describe('input hardening', () => {
  it.each([
    ['/tickets?limit=0', 'validation_error'],
    ['/tickets?limit=501', 'validation_error'],
    ['/tickets?limit=abc', 'validation_error'],
    ['/tickets?since=abc', 'invalid_cursor'],
    ['/tickets?since=-1', 'invalid_cursor'],
    ['/tickets?since=1.5', 'invalid_cursor'],
    ['/tickets?since=', 'invalid_cursor'],
    ['/tickets?since=1&since=2', 'invalid_cursor'],
    ['/tickets/not-a-uuid', 'validation_error'],
  ])('GET %s is 400 %s', async (path, code) => {
    const res = await app.get(path);
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect((await res.json()).code).toBe(code);
  });

  it('ST-005: SQL in since is rejected and the table survives', async () => {
    await create();
    const res = await app.get(`/tickets?since=${encodeURIComponent('1;DROP TABLE tickets')}`);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('invalid_cursor');
    expect((await app.get('/tickets')).status).toBe(200);
    const evil = await app.post('/tickets', { title: "x'); DROP TABLE tickets;--" });
    expect(evil.status).toBe(201); // stored as data, never interpolated
    expect(((await (await app.get('/tickets')).json()) as { items: unknown[] }).items).toHaveLength(
      2,
    );
  });

  it.each([
    [{ title: '' }],
    [{ title: 'a'.repeat(121) }],
    [{ title: 'ok', description: 'a'.repeat(2001) }],
    [{ title: 'ok', status: 'done' }],
    [{ title: 'ok', priority: 'urgent' }],
    [{ title: 'ok', changeSeq: 99 }],
    [{ title: 'bad\u0000nul' }],
    [{}],
    [[]],
  ])('POST %j is 400 validation_error', async (body) => {
    const res = await app.post('/tickets', body);
    expect(res.status).toBe(400);
    const problem = await res.json();
    expect(problem.code).toBe('validation_error');
    expect(Array.isArray(problem.errors)).toBe(true);
  });

  it('PATCH with empty body, unknown field or invalid JSON is 400', async () => {
    const t = await create();
    expect((await app.patch(`/tickets/${t.id}`, {})).status).toBe(400);
    expect((await app.patch(`/tickets/${t.id}`, { id: 'x' })).status).toBe(400);
    const bad = await fetch(`${app.baseUrl}/tickets/${t.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe('validation_error');
  });

  it('ST-001: a body above BODY_LIMIT_BYTES is 413 payload_too_large', async () => {
    const res = await fetch(`${app.baseUrl}/tickets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'x', description: 'y'.repeat(20_000) }),
    });
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe('payload_too_large');
  });

  it('415 for a Content-Type other than application/json on POST and PATCH', async () => {
    const t = await create();
    for (const [method, path] of [
      ['POST', '/tickets'],
      ['PATCH', `/tickets/${t.id}`],
    ] as const) {
      const res = await fetch(app.baseUrl + path, {
        method,
        headers: { 'content-type': 'text/plain' },
        body: '{"title":"x"}',
      });
      expect(res.status).toBe(415);
      expect((await res.json()).code).toBe('unsupported_media_type');
    }
  });

  it('unknown routes are 404 problem+json; problem bodies carry requestId and never leak internals', async () => {
    const res = await app.get('/nope', { headers: { 'x-request-id': 'req-123' } });
    expect(res.status).toBe(404);
    const problem = await res.json();
    expect(problem).toMatchObject({ code: 'not_found', requestId: 'req-123' });
    expect(res.headers.get('x-request-id')).toBe('req-123');
    expect(JSON.stringify(problem)).not.toMatch(/node_modules|\.ts|postgres:/);
  });

  it('replaces a hostile x-request-id by a generated one', async () => {
    const res = await app.get('/healthz', { headers: { 'x-request-id': 'bad id\twith spaces' } });
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ST-003: CORS headers only for allowed origins; nosniff on responses', async () => {
    const allowed = await app.get('/healthz', { headers: { origin: 'http://localhost:8090' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:8090');
    const denied = await app.get('/healthz', { headers: { origin: 'http://evil.example' } });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    expect(allowed.headers.get('x-content-type-options')).toBe('nosniff');
    const pre = await fetch(`${app.baseUrl}/tickets`, {
      method: 'OPTIONS',
      headers: {
        origin: 'http://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  });
});
