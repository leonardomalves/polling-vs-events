/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDemoLoad.test.tsx
 * @description Tests of the demo load hook: pacing with a throttled timer in a hidden tab (recovered) and in a visible one (forgiven), no stop on visibility change, a single run and cleanup on unmount.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDemoLoad } from './useDemoLoad';

let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
let ids = 0;

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** What a throttled timer does: the clock moves on and the interval does not fire during the jump. */
async function throttle(ms: number): Promise<void> {
  await act(async () => {
    vi.setSystemTime(Date.now() + ms);
    await vi.advanceTimersByTimeAsync(30);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  ids = 0;
  setVisibility('visible');
  fetchFn = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ id: `t-${++ids}` }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  setVisibility('visible');
});

const mount = () =>
  renderHook(() => useDemoLoad({ baseUrl: 'http://api.test', fetchFn: fetchFn as typeof fetch }));

describe('useDemoLoad', () => {
  it('runs one execution at a time', async () => {
    const { result } = mount();
    act(() => result.current.start(5));
    act(() => result.current.start(50)); // ignored: the first one is still running
    await flush(2000);
    expect(result.current.running).toBe(true);
    expect(result.current.requested).toBe(5);
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(5 * 2 + 1);
    act(() => result.current.stop());
    expect(result.current.summary?.reason).toBe('stopped');
  });

  it('a visibility change does not stop it, in either direction', async () => {
    const { result } = mount();
    act(() => result.current.start(5));
    await flush(1000);
    setVisibility('hidden');
    await flush(2000);
    expect(result.current.running).toBe(true);
    setVisibility('visible');
    await flush(1000);
    expect(result.current.running).toBe(true);
    expect(result.current.summary).toBeNull();
    act(() => result.current.stop());
  });

  it('in a hidden tab it recovers the delay of a throttled timer, so the average stays the requested one', async () => {
    const { result } = mount();
    act(() => result.current.start(20));
    await flush(1000);
    setVisibility('hidden');
    const before = fetchFn.mock.calls.length;
    await throttle(5000); // the browser let the timer sleep for 5 s
    await flush(500);
    const recovered = fetchFn.mock.calls.length - before;
    // 5.5 s at 20/s: the 5 s of delay came back (some 100 writes), in bursts bounded by the slots in flight
    expect(recovered).toBeGreaterThanOrEqual(100);
    expect(recovered).toBeLessThanOrEqual(20 * 5.6 + 2);
    act(() => result.current.stop());
    expect(result.current.summary?.dropped).toBe(0);
  });

  it('in a visible tab the same delay is forgiven: no burst after a frozen page', async () => {
    const { result } = mount();
    act(() => result.current.start(20));
    await flush(1000);
    const before = fetchFn.mock.calls.length;
    await throttle(5000);
    await flush(500);
    const sent = fetchFn.mock.calls.length - before;
    // only the short catch-up (250 ms) and the 0.5 s that followed
    expect(sent).toBeLessThanOrEqual(20 * 0.8 + 3);
    act(() => result.current.stop());
  });

  it('cancels the run and every timer on unmount, with nothing sent afterwards', async () => {
    const { result, unmount } = mount();
    act(() => result.current.start(10));
    await flush(1000);
    const before = fetchFn.mock.calls.length;
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await flush(5000);
    expect(fetchFn.mock.calls.length).toBe(before);
  });
});
