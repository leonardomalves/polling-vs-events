/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTelemetry.test.tsx
 * @description Collector checks with a simulated fetch: periodic scrapes, error to stale to recovery, pause, hidden tab, cleanup.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BACKOFF_MS, backoffDelayMs, useTelemetry } from './useTelemetry';

function body(n: number): string {
  return [
    `http_requests_total{method="GET",route="/tickets",status="200"} ${n * 10}`,
    `db_queries_total{op="read"} ${n * 10}`,
    'sse_clients_connected 1',
    'sse_max_connections 10',
  ].join('\n');
}

type Script = (call: number) => Response | Promise<Response>;

function makeFetch(script: Script) {
  let calls = 0;
  const fn = vi.fn<typeof fetch>(() => {
    calls++;
    return Promise.resolve(script(calls));
  });
  return fn;
}

const okAt = (n: number): Response => new Response(body(n), { status: 200 });

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  setVisibility('visible');
});

afterEach(() => {
  vi.useRealTimers();
  setVisibility('visible');
});

describe('backoffDelayMs', () => {
  it('doubles per failure and is capped', () => {
    expect(backoffDelayMs(2000, 1)).toBe(4000);
    expect(backoffDelayMs(2000, 2)).toBe(8000);
    expect(backoffDelayMs(2000, 10)).toBe(MAX_BACKOFF_MS);
  });
});

describe('useTelemetry', () => {
  it('scrapes at the interval and derives rates from the second scrape on', async () => {
    const fetchFn = makeFetch((n) => okAt(n));
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    expect(result.current.state).toBe('connecting');
    await flush();
    expect(result.current.state).toBe('ok');
    expect(result.current.points).toHaveLength(1);
    expect(result.current.points[0]?.v.httpRps).toBeNull(); // one scrape cannot give a rate
    await flush(2000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(result.current.points).toHaveLength(2);
    expect(result.current.points[1]?.v.httpRps).toBe(5); // 10 more requests in 2 s
    expect(result.current.lastCollectedAt).not.toBeNull();
    expect(fetchFn.mock.calls[0]?.[0]).toBe('http://api.test/metrics');
  });

  it('goes error -> then ok when the first scrape fails and the next succeeds', async () => {
    const fetchFn = makeFetch((n) => (n === 1 ? new Response('boom', { status: 503 }) : okAt(n)));
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush();
    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe('HTTP 503');
    expect(result.current.points).toHaveLength(0);
    await flush(4000); // backoff after one failure
    expect(result.current.state).toBe('ok');
    expect(result.current.error).toBeNull();
  });

  it('goes ok -> stale -> ok, keeps the points and never counts the failure as data', async () => {
    const fetchFn = makeFetch((n) => {
      if (n === 2 || n === 3) throw new Error('network down');
      return okAt(n);
    });
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush();
    expect(result.current.state).toBe('ok');
    await flush(2000);
    expect(result.current.state).toBe('stale');
    expect(result.current.error).toBe('network down');
    expect(result.current.points).toHaveLength(1);
    await flush(4000);
    expect(result.current.state).toBe('stale'); // second failure, backoff 8 s
    await flush(8000);
    expect(result.current.state).toBe('ok');
    expect(result.current.points).toHaveLength(2);
    // the baseline was dropped on failure: the first point after recovery has no rate
    expect(result.current.points[1]?.v.httpRps).toBeNull();
  });

  it('treats an empty exposition as a failure', async () => {
    const fetchFn = makeFetch(() => new Response('', { status: 200 }));
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush();
    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe('empty exposition');
  });

  it('pauses and resumes without losing history or stacking timers', async () => {
    const fetchFn = makeFetch((n) => okAt(n));
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush();
    await flush(2000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    act(() => result.current.pause());
    expect(result.current.paused).toBe(true);
    await flush(20_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    act(() => result.current.resume());
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(result.current.points).toHaveLength(3);
    await flush(2000);
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2); // next scrape + the request guard at most
  });

  it('keeps collecting while the tab is hidden, even with a throttled timer, and scrapes at once when it shows again', async () => {
    const fetchFn = makeFetch((n) => okAt(n));
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    act(() => setVisibility('hidden'));
    // the browser throttles a hidden tab: here the timer wakes up once per 10 s instead of every 2 s
    await flush(10_000);
    await flush(10_000);
    expect(fetchFn.mock.calls.length).toBeGreaterThanOrEqual(3);
    const collected = fetchFn.mock.calls.length;
    expect(result.current.points.length).toBe(collected);
    expect(result.current.state).toBe('ok');
    // rates still come from the deltas of the counters, across the longer gap too
    expect(result.current.points.at(-1)?.v.httpRps).not.toBeNull();
    act(() => setVisibility('visible'));
    await flush();
    expect(fetchFn.mock.calls.length).toBe(collected + 1);
    expect(result.current.points).toHaveLength(collected + 1);
  });

  it('does not overlap a scrape with the immediate one of the visibility change', async () => {
    let release: (r: Response) => void = () => undefined;
    let calls = 0;
    const fetchFn = vi.fn<typeof fetch>(() => {
      calls++;
      return calls === 1
        ? new Promise<Response>((resolve) => (release = resolve))
        : Promise.resolve(okAt(calls));
    });
    renderHook(() => useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }));
    await flush();
    act(() => setVisibility('hidden'));
    act(() => setVisibility('visible'));
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1); // the first one is still in flight
    release(okAt(1));
    await flush();
  });

  it('starts collecting when mounted in a hidden tab', async () => {
    setVisibility('hidden');
    const fetchFn = makeFetch((n) => okAt(n));
    renderHook(() => useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }));
    await flush(10_000);
    expect(fetchFn.mock.calls.length).toBeGreaterThan(1);
  });

  it('aborts the request and clears every timer on unmount', async () => {
    let signal: AbortSignal | undefined;
    const fetchFn = vi.fn<typeof fetch>((_input, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined); // never answers
    });
    const { unmount } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush(10);
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a scrape that hangs and tries again', async () => {
    let n = 0;
    const fetchFn = vi.fn<typeof fetch>((_input, init) => {
      n++;
      if (n > 1) return Promise.resolve(okAt(n));
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    const { result } = renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn }),
    );
    await flush(6000); // guard: max(5 s, 3 intervals)
    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe('timeout');
    await flush(4000);
    expect(result.current.state).toBe('ok');
  });

  it('reports each attempt to onCollect (kept apart from the polling/events counter)', async () => {
    const onCollect = vi.fn();
    const fetchFn = makeFetch((n) => okAt(n));
    renderHook(() =>
      useTelemetry({ url: 'http://api.test/metrics', intervalMs: 2000, fetchFn, onCollect }),
    );
    await flush();
    await flush(2000);
    expect(onCollect).toHaveBeenCalledTimes(2);
  });
});
