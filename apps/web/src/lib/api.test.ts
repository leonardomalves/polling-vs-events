/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        api.test.ts
 * @description HTTP client and request counter: URLs, problem+json errors, response validation and counting by kind.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it, vi } from 'vitest';
import { makeTicket, page } from '../test/helpers';
import { ApiError, createApi } from './api';
import { createRequestCounter, type RequestKind } from './requestCounter';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

describe('createApi', () => {
  it('RF-014: only the resync request names its kind in the x-pve-kind header', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(page([]))));
    const api = createApi({ baseUrl: 'http://api.test', fetchFn });
    await api.snapshot(10);
    await api.listSince(1);
    await api.listSince(1, 'resync');
    const headers = fetchFn.mock.calls.map((c) => (c[1]?.headers ?? {}) as Record<string, string>);
    expect(headers[0]).not.toHaveProperty('x-pve-kind');
    expect(headers[1]).not.toHaveProperty('x-pve-kind');
    expect(headers[2]?.['x-pve-kind']).toBe('resync');
  });

  it('builds the snapshot, since and stream URLs and counts each request by kind', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(page([]))));
    const counter = createRequestCounter();
    const api = createApi({
      baseUrl: 'http://api.test/',
      fetchFn,
      onRequest: counter.increment,
    });
    await api.snapshot(50);
    await api.listSince(7);
    await api.listSince(7, 'resync');
    api.noteStreamOpen();

    expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
      'http://api.test/tickets?limit=50',
      'http://api.test/tickets?since=7',
      'http://api.test/tickets?since=7',
    ]);
    expect(api.streamUrl(7)).toBe('http://api.test/stream?lastEventId=7');
    expect(counter.getSnapshot()).toEqual({
      total: 4,
      snapshot: 1,
      poll: 1,
      resync: 1,
      stream: 1,
      write: 0,
      metrics: 0,
    });
  });

  it('POSTs a ticket and returns the validated body', async () => {
    const created = makeTicket({ id: 'n', changeSeq: 901 });
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(created, 201)));
    const kinds: RequestKind[] = [];
    const api = createApi({ baseUrl: 'http://api.test', fetchFn, onRequest: (k) => kinds.push(k) });
    await expect(api.createTicket({ title: 'x' })).resolves.toEqual(created);
    const init = fetchFn.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"title":"x"}');
    expect(kinds).toEqual(['write']);
  });

  it('turns problem+json into an ApiError with status and code', async () => {
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(json({ code: 'dependency_unavailable', detail: 'db down' }, 503)),
    );
    const api = createApi({ baseUrl: 'http://api.test', fetchFn });
    const err = await api.snapshot(10).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, code: 'dependency_unavailable' });
    expect((err as ApiError).message).toBe('HTTP 503: db down');
  });

  it('survives an error body that is not JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('boom', { status: 502 })),
    );
    const api = createApi({ baseUrl: 'http://api.test', fetchFn });
    await expect(api.listSince(0)).rejects.toMatchObject({ status: 502, message: 'HTTP 502' });
  });

  it('rejects a response that does not match the contract', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ nope: true })));
    const api = createApi({ baseUrl: 'http://api.test', fetchFn });
    await expect(api.snapshot(10)).rejects.toThrow('Unexpected response shape');
    const bad = vi.fn<typeof fetch>(() => Promise.resolve(json({ id: 1 }, 201)));
    await expect(
      createApi({ baseUrl: 'http://api.test', fetchFn: bad }).createTicket({ title: 'x' }),
    ).rejects.toThrow('Unexpected response shape');
  });
});
