/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTicketsPolling.test.tsx
 * @description Polling hook with a scripted API and fake timers: cadence, cursor, hasMore, errors and cleanup (US-004).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, makeTicket, page, type FakeApi } from '../test/helpers';
import { useTicketsPolling } from './useTicketsPolling';

let api: FakeApi;

function setup(intervalMs = 2000) {
  return renderHook(() =>
    useTicketsPolling({ api, intervalMs, snapshotLimit: 100, random: () => 0.5 }),
  );
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useTicketsPolling', () => {
  it('loads the snapshot, then asks since=cursor at every interval', async () => {
    api.snapshot.mockResolvedValue(page([makeTicket({ id: 'a', changeSeq: 10 })]));
    const { result } = setup(2000);
    await flush();
    expect(result.current.state).toBe('polling');
    expect(result.current.tickets).toHaveLength(1);
    expect(api.listSince).not.toHaveBeenCalled();

    await flush(1999);
    expect(api.listSince).not.toHaveBeenCalled();
    await flush(1);
    expect(api.listSince).toHaveBeenNthCalledWith(1, 10);

    await flush(2000);
    await flush(2000);
    expect(api.listSince).toHaveBeenCalledTimes(3);
  });

  it('US-004-CA-02: honours a configured interval of 5000 ms', async () => {
    setup(5000);
    await flush();
    await flush(4999);
    expect(api.listSince).not.toHaveBeenCalled();
    await flush(1);
    await flush(5000);
    expect(api.listSince).toHaveBeenCalledTimes(2);
  });

  it('advances the cursor and applies new tickets without duplicating', async () => {
    api.snapshot.mockResolvedValue(page([makeTicket({ id: 'a', version: 1, changeSeq: 10 })]));
    api.listSince
      .mockResolvedValueOnce(
        page([
          makeTicket({ id: 'a', version: 2, changeSeq: 11 }),
          makeTicket({ id: 'b', changeSeq: 12 }),
        ]),
      )
      .mockResolvedValueOnce(page([makeTicket({ id: 'a', version: 2, changeSeq: 11 })], 12));
    const { result } = setup();
    await flush(2000);
    expect(result.current.tickets.map((t) => `${t.id}@${t.version}`)).toEqual(['b@1', 'a@2']);
    await flush(2000);
    expect(api.listSince).toHaveBeenNthCalledWith(2, 12);
    expect(result.current.tickets).toHaveLength(2);
  });

  it('repeats immediately while hasMore is true', async () => {
    api.snapshot.mockResolvedValue(page([], 0));
    api.listSince
      .mockResolvedValueOnce(page([makeTicket({ id: 'a', changeSeq: 1 })], 1, true))
      .mockResolvedValueOnce(page([makeTicket({ id: 'b', changeSeq: 2 })], 2, true))
      .mockResolvedValueOnce(page([makeTicket({ id: 'c', changeSeq: 3 })], 3, false));
    const { result } = setup();
    await flush(2000);
    expect(api.listSince.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
    expect(result.current.tickets).toHaveLength(3);
  });

  it('shows retry_wait on a failed poll and recovers on the next one', async () => {
    api.listSince.mockRejectedValueOnce(new Error('HTTP 503'));
    const { result } = setup();
    await flush(2000);
    expect(result.current.state).toBe('retry_wait');
    expect(result.current.error).toBe('HTTP 503');
    await flush(2000);
    expect(result.current.state).toBe('polling');
    expect(result.current.error).toBeNull();
  });

  it('retries a failed snapshot with backoff', async () => {
    api.snapshot.mockRejectedValueOnce(new Error('network'));
    const { result } = setup();
    await flush();
    expect(result.current.state).toBe('retry_wait');
    await flush(750);
    expect(api.snapshot).toHaveBeenCalledTimes(2);
    expect(result.current.state).toBe('polling');
  });

  it('stops polling on unmount', async () => {
    const { unmount } = setup();
    await flush(2000);
    expect(api.listSince).toHaveBeenCalledTimes(1);
    unmount();
    await flush(10_000);
    expect(api.listSince).toHaveBeenCalledTimes(1);
  });
});
