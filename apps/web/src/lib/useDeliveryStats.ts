/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDeliveryStats.ts
 * @description Feeds the delivery tracker from the ticket feed: every ticket seen with a higher changeSeq is a receipt.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useRef, useState } from 'react';
import {
  createDeliveryTracker,
  type DeliveryStats,
  type DeliveryTracker,
} from '../domain/delivery';
import type { Ticket } from '../domain/types';
import type { ClientState } from './clientState';

export interface DeliveryFeed {
  stats: DeliveryStats;
  /** False until the initial snapshot is in: before that nothing is measured. */
  ready: boolean;
}

/**
 * The snapshot (and any later snapshot reload) is a baseline, not a delivery: only tickets that
 * arrive afterwards with a higher changeSeq are measured, at the moment the feed reports them.
 */
export function useDeliveryStats(
  tickets: readonly Ticket[],
  state: ClientState,
  now: () => number = Date.now,
): DeliveryFeed {
  const trackerRef = useRef<DeliveryTracker | null>(null);
  trackerRef.current ??= createDeliveryTracker();
  const tracker = trackerRef.current;
  const maxSeq = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (state === 'loading_snapshot') {
      maxSeq.current = null; // a reload re-baselines
      setReady(false);
      return;
    }
    const top = tickets.reduce((m, t) => Math.max(m, t.changeSeq), 0);
    if (maxSeq.current === null) {
      maxSeq.current = top;
      setReady(true);
      return;
    }
    const received = now();
    let any = false;
    for (const t of tickets) {
      if (t.changeSeq > maxSeq.current) {
        tracker.record(received, t.updatedAt);
        any = true;
      }
    }
    maxSeq.current = Math.max(maxSeq.current, top);
    if (any) setTick((n) => n + 1);
  }, [tickets, state, tracker, now]);

  useEffect(() => {
    // the window slides even when nothing arrives
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  void tick;
  return { stats: tracker.stats(now()), ready };
}
