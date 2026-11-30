/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        requestCounter.ts
 * @description Observable counter of the HTTP requests the panel itself issues (visual proof of polling vs events).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useState, useSyncExternalStore } from 'react';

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
}

const ZERO: RequestCounts = {
  total: 0,
  snapshot: 0,
  poll: 0,
  resync: 0,
  stream: 0,
  write: 0,
  metrics: 0,
};

export function createRequestCounter(): RequestCounter {
  let counts: RequestCounts = ZERO;
  const listeners = new Set<() => void>();
  return {
    increment(kind) {
      const total = kind === 'metrics' ? counts.total : counts.total + 1;
      counts = { ...counts, total, [kind]: counts[kind] + 1 };
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => counts,
  };
}

/** One counter per mounted page, so each page starts at zero. */
export function useRequestCounter(): RequestCounter {
  const [counter] = useState(createRequestCounter);
  return counter;
}

export function useRequestCounts(counter: RequestCounter): RequestCounts {
  return useSyncExternalStore(counter.subscribe, counter.getSnapshot, counter.getSnapshot);
}
