/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        requestCounter.ts
 * @description Observable counter of the HTTP requests the panel itself issues, with the total, the split by kind and the rate over the last 60 s (visual proof of polling vs events).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

export type RequestKind = 'snapshot' | 'poll' | 'resync' | 'stream' | 'write' | 'metrics';

export interface RequestCounts {
  total: number;
  snapshot: number;
  poll: number;
  resync: number;
  stream: number;
  write: number;
  /** Scrapes of GET /metrics: tracked apart and never part of `total` (not part of the comparison). */
  metrics: number;
}

export interface RequestCounter {
  increment(kind: RequestKind): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): RequestCounts;
  /** Requests made in the last `windowMs` (default 60 s, so the number is also req/min); /metrics scrapes never count. */
  recent(nowMs?: number, windowMs?: number): number;
}

/** Window of the requests-per-minute rate. */
export const RATE_WINDOW_MS = 60_000;

const ZERO: RequestCounts = {
  total: 0,
  snapshot: 0,
  poll: 0,
  resync: 0,
  stream: 0,
  write: 0,
  metrics: 0,
};

export function createRequestCounter(clock: () => number = Date.now): RequestCounter {
  let counts: RequestCounts = ZERO;
  let stamps: number[] = [];
  const listeners = new Set<() => void>();
  return {
    increment(kind) {
      const total = kind === 'metrics' ? counts.total : counts.total + 1;
      counts = { ...counts, total, [kind]: counts[kind] + 1 };
      if (kind !== 'metrics') stamps.push(clock());
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => counts,
    recent(nowMs = clock(), windowMs = RATE_WINDOW_MS) {
      // only the newest RATE_WINDOW_MS are kept; a shorter window is answered from the same list
      stamps = stamps.filter((at) => at > nowMs - RATE_WINDOW_MS);
      return stamps.filter((at) => at > nowMs - windowMs).length;
    },
  };
}

/** One counter per mounted page, so each page starts at zero. */
export function useRequestCounter(): RequestCounter {
  const [counter] = useState(() => createRequestCounter());
  return counter;
}

export function useRequestCounts(counter: RequestCounter): RequestCounts {
  return useSyncExternalStore(counter.subscribe, counter.getSnapshot, counter.getSnapshot);
}

/** Requests of the last minute (req/min), recomputed every `everyMs` and on every new request. */
export function useRequestRate(counter: RequestCounter, everyMs = 1000): number {
  const counts = useRequestCounts(counter);
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  void counts.total;
  return counter.recent();
}
