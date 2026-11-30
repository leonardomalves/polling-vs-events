/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        requestCounter.test.tsx
 * @description Request counter: total and split by kind, /metrics apart, the rate over the last 60 s and the hooks that read it.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RATE_WINDOW_MS,
  createRequestCounter,
  useRequestCounter,
  useRequestCounts,
  useRequestRate,
} from './requestCounter';

describe('createRequestCounter', () => {
  it('counts the total and each kind, keeping /metrics out of the total', () => {
    const counter = createRequestCounter();
    counter.increment('snapshot');
    counter.increment('poll');
    counter.increment('metrics');
    expect(counter.getSnapshot()).toMatchObject({ total: 2, snapshot: 1, poll: 1, metrics: 1 });
  });

  it('counts the requests of the last 60 s (req/min), never the scrapes', () => {
    let now = 1_000_000;
    const counter = createRequestCounter(() => now);
    for (let i = 0; i < 5; i++) {
      counter.increment('poll');
      now += 10_000;
    }
    counter.increment('metrics');
    // the stamps are at 0, 10, 20, 30 and 40 s; now is 50 s
    expect(counter.recent(now)).toBe(5);
    expect(counter.recent(now, 25_000)).toBe(2);
    // 30 s later the first three have left the minute
    expect(counter.recent(now + 30_000)).toBe(2);
    expect(counter.recent(now + 120_000)).toBe(0);
    expect(RATE_WINDOW_MS).toBe(60_000);
  });

  it('notifies subscribers and stops after unsubscribe', () => {
    const counter = createRequestCounter();
    const seen: number[] = [];
    const off = counter.subscribe(() => seen.push(counter.getSnapshot().total));
    counter.increment('write');
    off();
    counter.increment('write');
    expect(seen).toEqual([1]);
  });
});

describe('hooks', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('useRequestCounter keeps one counter per mounted component', () => {
    const { result, rerender } = renderHook(() => useRequestCounter());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('useRequestCounts follows the counter', () => {
    const counter = createRequestCounter();
    const { result } = renderHook(() => useRequestCounts(counter));
    expect(result.current.total).toBe(0);
    act(() => counter.increment('poll'));
    expect(result.current.total).toBe(1);
  });

  it('useRequestRate rises with new requests and falls as they age out of the minute', () => {
    vi.setSystemTime(2_000_000);
    const counter = createRequestCounter();
    function Probe() {
      return <output data-testid="rate">{useRequestRate(counter)}</output>;
    }
    render(<Probe />);
    expect(screen.getByTestId('rate').textContent).toBe('0');
    act(() => {
      counter.increment('poll');
      counter.increment('poll');
    });
    expect(screen.getByTestId('rate').textContent).toBe('2');
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByTestId('rate').textContent).toBe('0');
  });
});
