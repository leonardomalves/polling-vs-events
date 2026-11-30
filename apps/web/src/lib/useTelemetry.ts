/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTelemetry.ts
 * @description Periodic GET /metrics collector: AbortController, backoff, stale detection, pause and hidden-tab suspension.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseExposition } from '../domain/prometheus';
import {
  createHistory,
  derivePoint,
  pickReference,
  QUANTILE_WINDOW_MS,
  type Snapshot,
  type TelemetryPoint,
} from '../domain/telemetry';
import type { RingBuffer } from '../domain/ringBuffer';
import type { CollectionState } from '../domain/thresholds';

export interface TelemetryOptions {
  /** Absolute URL of GET /metrics. */
  url: string;
  intervalMs: number;
  fetchFn?: typeof fetch;
  now?: () => number;
  /** Called once per scrape attempt (the page may count it apart from the polling/events counter). */
  onCollect?: () => void;
}

export interface TelemetryFeed {
  points: TelemetryPoint[];
  state: CollectionState;
  /** Local time of the newest successful scrape. */
  lastCollectedAt: number | null;
  error: string | null;
  paused: boolean;
  pause(): void;
  resume(): void;
  collections: number;
}

/** Largest wait between attempts while the API is failing. */
export const MAX_BACKOFF_MS = 30_000;

export function backoffDelayMs(intervalMs: number, failures: number): number {
  return Math.min(MAX_BACKOFF_MS, intervalMs * 2 ** Math.max(0, failures));
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useTelemetry(options: TelemetryOptions): TelemetryFeed {
  const { url, intervalMs } = options;
  const helpers = useRef({
    fetchFn: options.fetchFn,
    now: options.now,
    onCollect: options.onCollect,
  });
  helpers.current = { fetchFn: options.fetchFn, now: options.now, onCollect: options.onCollect };

  const [points, setPoints] = useState<TelemetryPoint[]>([]);
  const [state, setState] = useState<CollectionState>('connecting');
  const [lastCollectedAt, setLast] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [collections, setCollections] = useState(0);
  // the history outlives pause/resume; it is rebuilt only when the interval (and so the capacity) changes
  const historyRef = useRef<{ intervalMs: number; buffer: RingBuffer<TelemetryPoint> } | null>(
    null,
  );

  useEffect(() => {
    if (paused) return undefined;
    const clock = (): number => (helpers.current.now ?? Date.now)();
    if (historyRef.current === null || historyRef.current.intervalMs !== intervalMs) {
      historyRef.current = { intervalMs, buffer: createHistory(intervalMs) };
    }
    const history = historyRef.current.buffer;
    const recent: Snapshot[] = [];
    let prev: Snapshot | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let guard: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let failures = 0;
    let gotData = history.size > 0;
    let collecting = false;

    const clearTimer = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };

    const schedule = (ms: number): void => {
      clearTimer();
      if (disposed) return;
      timer = setTimeout(() => void collect(), ms);
    };

    const collect = async (): Promise<void> => {
      clearTimer();
      if (disposed || collecting) return;
      collecting = true;
      const own = new AbortController();
      controller = own;
      // a scrape that hangs must not block the loop: give up after a few intervals
      guard = setTimeout(() => own.abort(), Math.max(5000, intervalMs * 3));
      helpers.current.onCollect?.();
      try {
        const doFetch = helpers.current.fetchFn ?? ((i, init) => fetch(i, init));
        const res = await doFetch(url, {
          headers: { accept: 'text/plain' },
          cache: 'no-store',
          signal: own.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const exp = parseExposition(await res.text());
        if (disposed) return;
        if (exp.samples.length === 0) throw new Error('empty exposition');
        const snap: Snapshot = { t: clock(), exp };
        const ref = pickReference(recent, snap.t);
        history.push(derivePoint(prev, snap, ref));
        prev = snap;
        recent.push(snap);
        while (
          recent.length > 0 &&
          (recent[0] as Snapshot).t < snap.t - QUANTILE_WINDOW_MS - 10_000
        )
          recent.shift();
        failures = 0;
        gotData = true;
        setPoints(history.toArray());
        setLast(snap.t);
        setError(null);
        setState('ok');
        setCollections((n) => n + 1);
        schedule(intervalMs);
      } catch (err) {
        if (disposed) return;
        failures++;
        // the baseline is no longer adjacent: rates restart from the next two good scrapes
        prev = null;
        recent.length = 0;
        setError(own.signal.aborted ? 'timeout' : describe(err));
        setState(gotData ? 'stale' : 'error');
        schedule(backoffDelayMs(intervalMs, failures));
      } finally {
        clearTimeout(guard);
        guard = undefined;
        collecting = false;
        if (controller === own) controller = null;
      }
    };

    // A hidden tab keeps collecting: the browser may throttle the timer to 1 s or more, which is fine
    // because the rates come from the deltas of the counters and the time between two scrapes. When the
    // tab shows again the panel scrapes at once instead of waiting for the next (possibly late) timer.
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible' && !disposed) void collect();
    };

    document.addEventListener('visibilitychange', onVisibility);
    void collect();

    return () => {
      disposed = true;
      clearTimer();
      if (guard !== undefined) clearTimeout(guard);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [url, intervalMs, paused]);

  const pause = useCallback(() => setPaused(true), []);
  const resume = useCallback(() => setPaused(false), []);

  return useMemo(
    () => ({ points, state, lastCollectedAt, error, paused, pause, resume, collections }),
    [points, state, lastCollectedAt, error, paused, pause, resume, collections],
  );
}
