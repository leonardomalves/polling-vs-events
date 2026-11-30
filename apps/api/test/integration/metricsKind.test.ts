/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        metricsKind.test.ts
 * @description IT-015: http_requests_total and db_queries_total carry the kind label; op totals unchanged; bounded cardinality; CORS for x-pve-kind.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KINDS } from '../../src/observability/kind.js';
import { readMetric, resetTickets, startApp, type TestApp } from '../helpers/stack.js';

let app: TestApp;

beforeEach(async () => {
  await resetTickets();
  app = await startApp();
});

afterEach(() => app.stop());

const http = (kind: string, method: string, route = '/tickets') =>
  app.metric('http_requests_total', { kind, method, route });

describe('IT-015: kind label', () => {
  it('labels HTTP requests and repository queries with the right kind', async () => {
    const h0 = {
      snapshot: await http('snapshot', 'GET'),
      poll: await http('poll', 'GET'),
      resync: await http('resync', 'GET'),
      post: await http('write', 'POST'),
      patch: await http('write', 'PATCH', '/tickets/:id'),
    };
    const d0 = {
      snapshot: await app.metric('db_queries_total', { kind: 'snapshot' }),
      poll: await app.metric('db_queries_total', { kind: 'poll' }),
      write: await app.metric('db_queries_total', { kind: 'write' }),
      read: await app.metric('db_queries_total', { op: 'read' }),
      wr: await app.metric('db_queries_total', { op: 'write' }),
    };

    expect((await app.get('/tickets')).status).toBe(200);
    expect((await app.get('/tickets?since=0')).status).toBe(200);
    const resync = await app.get('/tickets?since=0', { headers: { 'x-pve-kind': 'resync' } });
    expect(resync.status).toBe(200);
    const bogus = await app.get('/tickets?since=0', { headers: { 'x-pve-kind': 'bogus' } });
    expect(bogus.status).toBe(200);
    const created = await (await app.post('/tickets', { title: 'kind' })).json();
    expect((await app.patch(`/tickets/${created.id}`, { title: 'kind 2' })).status).toBe(200);

    expect(await http('snapshot', 'GET')).toBe(h0.snapshot + 1);
    expect(await http('poll', 'GET')).toBe(h0.poll + 2); // plain + invalid header value
    expect(await http('resync', 'GET')).toBe(h0.resync + 1);
    expect(await http('write', 'POST')).toBe(h0.post + 1);
    expect(await http('write', 'PATCH', '/tickets/:id')).toBe(h0.patch + 1);

    // db: snapshot 1; poll 3 (resync is indistinguishable); insert and update are writes
    expect(await app.metric('db_queries_total', { kind: 'snapshot' })).toBe(d0.snapshot + 1);
    expect(await app.metric('db_queries_total', { kind: 'poll' })).toBe(d0.poll + 3);
    expect(await app.metric('db_queries_total', { kind: 'write' })).toBe(d0.write + 2);
    expect(await app.metric('db_queries_total', { kind: 'resync' })).toBe(0);
    // the sum by op is what the benchmark and the dashboard read: 4 reads, 2 writes
    expect(await app.metric('db_queries_total', { op: 'read' })).toBe(d0.read + 4);
    expect(await app.metric('db_queries_total', { op: 'write' })).toBe(d0.wr + 2);
  });

  it('GET /tickets/:id, health and metrics are other', async () => {
    const created = await (await app.post('/tickets', { title: 'x' })).json();
    const scrape = async () => {
      const text = await (await fetch(`${app.baseUrl}/metrics`)).text();
      return {
        http: readMetric(text, 'http_requests_total', { kind: 'other' }),
        db: readMetric(text, 'db_queries_total', { kind: 'other' }),
      };
    };
    const before = await scrape(); // this scrape is itself counted, only after it is rendered
    await app.get(`/tickets/${created.id}`);
    await app.get('/healthz');
    const after = await scrape();
    // GET /tickets/:id, /healthz and the first scrape; the second scrape is not yet counted
    expect(after.http - before.http).toBe(3);
    expect(after.db - before.db).toBe(1); // tickets.get_by_id
  });

  it('keeps cardinality bounded: kind only takes values from the closed list', async () => {
    for (const value of ['a', 'b', 'c', 'resync', 'x'.repeat(40)]) {
      await app.get('/tickets?since=0', { headers: { 'x-pve-kind': value } });
    }
    await app.get('/tickets?since=1&limit=5');
    await app.get('/nope');
    // /stream is counted by its own route, outside the generic hook: it must carry kind too
    const abort = new AbortController();
    const stream = await fetch(`${app.baseUrl}/stream`, { signal: abort.signal });
    expect(stream.status).toBe(200);
    abort.abort();
    const text = await (await fetch(`${app.baseUrl}/metrics`)).text();
    expect(text).toMatch(/http_requests_total\{[^}]*route="\/stream"[^}]*kind="other"/);
    const kinds = new Set<string>();
    for (const line of text.split('\n')) {
      if (!/^(http_requests_total|db_queries_total)\{/.test(line)) continue;
      const k = line.match(/kind="([^"]*)"/)?.[1];
      expect(k).toBeDefined();
      kinds.add(k as string);
    }
    for (const k of kinds) expect(KINDS).toContain(k);
    const dbSeries = text.split('\n').filter((l) => l.startsWith('db_queries_total{'));
    expect(dbSeries.length).toBeLessThanOrEqual(5); // the op/kind pairs that exist
  });

  it('CORS preflight allows x-pve-kind for allowed origins and still refuses others', async () => {
    const preflight = (origin: string) =>
      fetch(`${app.baseUrl}/tickets`, {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'x-pve-kind',
        },
      });
    const ok = await preflight('http://localhost:8090');
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:8090');
    const allowed = ok.headers.get('access-control-allow-headers') ?? '';
    expect(allowed.toLowerCase()).toContain('x-pve-kind');
    expect(allowed).not.toContain('*');

    const denied = await preflight('http://evil.example');
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });
});
