/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTicketsPolling.ts
 * @description Mode A hook (docs/03 7.7): snapshot, then GET /tickets?since=cursor every interval; hasMore repeats at once.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { retryDelayMs } from '../domain/resetPolicy';
import { applyTickets, emptyStore, sortedTickets } from '../domain/ticketStore';
import type { Ticket } from '../domain/types';
import type { Api } from './api';
import type { ClientState } from './clientState';

export interface PollingOptions {
  api: Api;
  intervalMs: number;
  snapshotLimit: number;
  /** False keeps the hook idle (a page that owns both hooks uses only one). */
  enabled?: boolean;
  random?: () => number;
  now?: () => number;
}

export interface TicketsFeed {
  tickets: Ticket[];
  state: ClientState;
  error: string | null;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useTicketsPolling(options: PollingOptions): TicketsFeed {
  const { api, intervalMs, snapshotLimit, enabled = true } = options;
  // injected helpers may change identity on every render; they must not restart the effect
  const helpers = useRef({ random: options.random, now: options.now });
  helpers.current = { random: options.random, now: options.now };
  const [store, apply] = useReducer(applyTickets, undefined, emptyStore);
  const [state, setState] = useState<ClientState>('loading_snapshot');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const rand = (): number => (helpers.current.random ?? Math.random)();
    const clock = (): number => (helpers.current.now ?? Date.now)();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor = 0;
    let attempt = 0;

    const schedule = (fn: () => void, ms: number): void => {
      timer = setTimeout(fn, ms);
    };

    const poll = async (): Promise<void> => {
      const startedAt = clock();
      try {
        let hasMore = true;
        while (hasMore) {
          const page = await api.listSince(cursor);
          if (disposed) return;
          apply(page.items);
          cursor = page.cursor;
          hasMore = page.hasMore;
        }
        setError(null);
        setState('polling');
      } catch (err) {
        if (disposed) return;
        setError(describe(err));
        setState('retry_wait');
      }
      // fixed-rate schedule: the interval is measured from the start of the previous call
      schedule(() => void poll(), Math.max(0, intervalMs - (clock() - startedAt)));
    };

    const loadSnapshot = async (): Promise<void> => {
      setState('loading_snapshot');
      try {
        const page = await api.snapshot(snapshotLimit);
        if (disposed) return;
        apply(page.items);
        cursor = page.cursor;
        attempt = 0;
        setError(null);
        setState('polling');
        schedule(() => void poll(), intervalMs);
      } catch (err) {
        if (disposed) return;
        setError(describe(err));
        setState('retry_wait');
        schedule(() => void loadSnapshot(), retryDelayMs(attempt++, rand));
      }
    };

    void loadSnapshot();
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [api, intervalMs, snapshotLimit, enabled]);

  const tickets = useMemo(() => sortedTickets(store), [store]);
  return { tickets, state, error };
}
