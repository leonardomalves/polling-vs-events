/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTicketsEvents.test.tsx
 * @description Events hook with a fake EventSource and scripted API: snapshot, named events, duplicates, reset, errors, resync.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeEventSource,
  eventFor,
  fakeApi,
  makeTicket,
  page,
  type FakeApi,
} from '../test/helpers';
import { useTicketsEvents, type EventsOptions } from './useTicketsEvents';

let api: FakeApi;

function setup(over: Partial<EventsOptions> = {}) {
  const options: EventsOptions = {
    api,
    snapshotLimit: 100,
    resetJitterMs: 2000,
    resyncSeconds: 0,
    createEventSource: (url) => new FakeEventSource(url),
    random: () => 0.5,
    ...over,
  };
  return renderHook(() => useTicketsEvents(options));
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
  api = fakeApi();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useTicketsEvents', () => {
  it('loads the snapshot, then opens the stream with lastEventId = cursor', async () => {
    api.snapshot.mockResolvedValue(
      page([
        makeTicket({ id: 'a', version: 1, changeSeq: 10 }),
        makeTicket({ id: 'b', changeSeq: 12 }),
      ]),
    );
    const { result } = setup();
    expect(result.current.state).toBe('loading_snapshot');
    await flush();
    expect(api.snapshot).toHaveBeenCalledWith(100);
    expect(result.current.tickets.map((t) => t.id)).toEqual(['b', 'a']);
    expect(result.current.state).toBe('connecting');
    expect(FakeEventSource.last.url).toBe('http://api.test/stream?lastEventId=12');
    expect(api.noteStreamOpen).toHaveBeenCalledTimes(1);

    act(() => FakeEventSource.last.open());
    expect(result.current.state).toBe('open');
  });

  it('handles the named ticket event and applies it', async () => {
    const { result } = setup();
    await flush();
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.emit(
        'ticket',
        eventFor(makeTicket({ id: 'a', version: 1, changeSeq: 5 }), 'ticket.created'),
      );
    });
    expect(result.current.tickets).toHaveLength(1);
  });

  it('US-002-CA-03: the same event delivered twice does not duplicate the row', async () => {
    const { result } = setup();
    await flush();
    const frame = eventFor(makeTicket({ id: 'a', version: 2, changeSeq: 7 }));
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.emit('ticket', frame);
      FakeEventSource.last.emit('ticket', frame);
    });
    expect(result.current.tickets).toHaveLength(1);
    expect(result.current.tickets[0]?.version).toBe(2);
  });

  it('ignores older versions arriving after a newer one (reordering and replay overlap)', async () => {
    const { result } = setup();
    await flush();
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.emit(
        'ticket',
        eventFor(makeTicket({ id: 'a', version: 3, changeSeq: 9 })),
      );
      FakeEventSource.last.emit(
        'ticket',
        eventFor(makeTicket({ id: 'a', version: 2, changeSeq: 8 })),
      );
    });
    expect(result.current.tickets).toHaveLength(1);
    expect(result.current.tickets[0]?.version).toBe(3);
  });

  it('ignores a malformed ticket frame without breaking the stream', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { result } = setup();
    await flush();
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.emit('ticket', '{"id":');
    });
    expect(result.current.tickets).toHaveLength(0);
    expect(result.current.state).toBe('open');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('US-002-CA-04: reset closes the source, reloads the snapshot after jitter and reconnects from the new cursor', async () => {
    api.snapshot.mockResolvedValueOnce(page([makeTicket({ id: 'a', changeSeq: 10 })]));
    const { result } = setup();
    await flush();
    const first = FakeEventSource.last;
    act(() => first.open());

    api.snapshot.mockResolvedValueOnce(
      page([makeTicket({ id: 'a', changeSeq: 10 }), makeTicket({ id: 'b', changeSeq: 40 })]),
    );
    act(() => first.emit('reset', '{"reason":"below_coverage_floor","cursor":40}'));
    expect(first.closed).toBe(true);
    expect(result.current.state).toBe('loading_snapshot');
    expect(result.current.resets).toBe(1);

    // jitter = floor(0.5 * 2000) = 1000 ms: nothing happens before it
    await flush(999);
    expect(api.snapshot).toHaveBeenCalledTimes(1);
    await flush(1);
    expect(api.snapshot).toHaveBeenCalledTimes(2);

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.last.url).toBe('http://api.test/stream?lastEventId=40');
    expect(result.current.tickets.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('waits an extra 1 s from the third reset inside 10 s', async () => {
    const { result } = setup({ resetJitterMs: 0 });
    await flush();

    for (const expectedDelay of [0, 0, 1000]) {
      const before = api.snapshot.mock.calls.length;
      act(() => FakeEventSource.last.emit('reset', '{"reason":"subscriber_gap","cursor":0}'));
      if (expectedDelay > 0) {
        await flush(expectedDelay - 1);
        expect(api.snapshot).toHaveBeenCalledTimes(before);
        await flush(1);
      } else {
        await flush(0);
      }
      expect(api.snapshot).toHaveBeenCalledTimes(before + 1);
    }
    expect(result.current.resets).toBe(3);
  });

  it('keeps the native reconnection: error while open means reconnecting, ready means open again', async () => {
    const { result } = setup();
    await flush();
    const es = FakeEventSource.last;
    act(() => es.open());
    act(() => es.dropAndRetry());
    expect(result.current.state).toBe('reconnecting');
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => es.open());
    expect(result.current.state).toBe('open');
    expect(es.closed).toBe(false);
  });

  it('reloads the snapshot with backoff when the browser gives up on the stream', async () => {
    const { result } = setup();
    await flush();
    act(() => FakeEventSource.last.fail());
    expect(result.current.state).toBe('retry_wait');
    expect(result.current.error).toBe('stream closed by the server');
    // attempt 0 with random 0.5: 500 + 0.5 * 500 = 750 ms
    await flush(749);
    expect(api.snapshot).toHaveBeenCalledTimes(1);
    await flush(1);
    expect(api.snapshot).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('retries a failed snapshot and recovers', async () => {
    api.snapshot.mockRejectedValueOnce(new Error('HTTP 503'));
    const { result } = setup();
    await flush();
    expect(result.current.state).toBe('retry_wait');
    expect(result.current.error).toBe('HTTP 503');
    expect(FakeEventSource.instances).toHaveLength(0);
    await flush(750);
    expect(result.current.state).toBe('connecting');
    expect(result.current.error).toBeNull();
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('resync polls since the last cursor every N seconds when enabled', async () => {
    api.snapshot.mockResolvedValue(page([makeTicket({ id: 'a', changeSeq: 10 })]));
    api.listSince.mockResolvedValue(page([makeTicket({ id: 'b', changeSeq: 11 })]));
    const { result } = setup({ resyncSeconds: 5 });
    await flush();
    await flush(4999);
    expect(api.listSince).not.toHaveBeenCalled();
    await flush(1);
    expect(api.listSince).toHaveBeenCalledWith(10, 'resync');
    expect(result.current.tickets.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('does not resync when VITE_EVENTS_RESYNC_SECONDS is 0', async () => {
    setup({ resyncSeconds: 0 });
    await flush(60_000);
    expect(api.listSince).not.toHaveBeenCalled();
  });

  it('closes the source and stops timers on unmount', async () => {
    const { unmount } = setup({ resyncSeconds: 5 });
    await flush();
    const es = FakeEventSource.last;
    unmount();
    expect(es.closed).toBe(true);
    await flush(30_000);
    expect(api.listSince).not.toHaveBeenCalled();
    expect(api.snapshot).toHaveBeenCalledTimes(1);
  });
});
