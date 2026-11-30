/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTicketsEvents.ts
 * @description Mode B hook (docs/03 6.2 and 7.8): snapshot, EventSource with named events, reset handling, optional resync.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createResetThrottle, resetJitterMs, retryDelayMs } from '../domain/resetPolicy';
import { applyTickets, emptyStore, sortedTickets } from '../domain/ticketStore';
import { parseReadyData, parseTicketEvent } from '../domain/types';
import type { Api } from './api';
import type { ClientState } from './clientState';
import type { TicketsFeed } from './useTicketsPolling';

/** The slice of EventSource the hook relies on; lets tests inject a fake. */
export interface EventSourceLike {
  readonly readyState: number;
  onerror: ((event: Event) => void) | null;
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
  close(): void;
}

/** EventSource.CLOSED. A closed source will not retry by itself (for example after an HTTP 503). */
const CLOSED = 2;

export interface EventsOptions {
  api: Api;
  snapshotLimit: number;
  resetJitterMs: number;
  /** 0 disables the optional resync. */
  resyncSeconds: number;
  /** False keeps the hook idle (a page that owns both hooks uses only one). */
  enabled?: boolean;
  createEventSource?: (url: string) => EventSourceLike;
  random?: () => number;
  now?: () => number;
}

export interface EventsFeed extends TicketsFeed {
  /** Number of `reset` events handled since mount. */
  resets: number;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function defaultFactory(url: string): EventSourceLike {
  return new EventSource(url);
}

export function useTicketsEvents(options: EventsOptions): EventsFeed {
  const { api, snapshotLimit, resetJitterMs: jitterMax, resyncSeconds, enabled = true } = options;
  // injected helpers may change identity on every render; they must not restart the effect
  const helpers = useRef({
    createEventSource: options.createEventSource,
    random: options.random,
    now: options.now,
  });
  helpers.current = {
    createEventSource: options.createEventSource,
    random: options.random,
    now: options.now,
  };
  const [store, apply] = useReducer(applyTickets, undefined, emptyStore);
  const [state, setState] = useState<ClientState>('loading_snapshot');
  const [error, setError] = useState<string | null>(null);
  const [resets, setResets] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const rand = (): number => (helpers.current.random ?? Math.random)();
    const clock = (): number => (helpers.current.now ?? Date.now)();
    const factory = (url: string): EventSourceLike =>
      (helpers.current.createEventSource ?? defaultFactory)(url);
    const throttle = createResetThrottle();
    let disposed = false;
    let es: EventSourceLike | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    let resyncTimer: ReturnType<typeof setInterval> | undefined;
    let cursor = 0;
    let attempt = 0;
    let wasOpen = false;

    const closeSource = (): void => {
      if (es !== null) {
        es.onerror = null;
        es.close();
        es = null;
      }
      wasOpen = false;
    };

    const restartLater = (ms: number): void => {
      restartTimer = setTimeout(() => void loadSnapshot(), ms);
    };

    const connect = (): void => {
      setState('connecting');
      api.noteStreamOpen();
      const source = factory(api.streamUrl(cursor));
      es = source;

      source.addEventListener('ready', (event) => {
        if (disposed || es !== source) return;
        // the payload is informational (replay mode, floor); a malformed one must not block the stream
        void parseReadyData(event.data);
        wasOpen = true;
        attempt = 0;
        setError(null);
        setState('open');
      });

      source.addEventListener('ticket', (event) => {
        if (disposed || es !== source) return;
        const parsed = parseTicketEvent(event.data);
        if (parsed === null) {
          console.warn('[pve-web] ignoring malformed ticket event');
          return;
        }
        apply([parsed.ticket]);
        cursor = Math.max(cursor, parsed.id);
      });

      source.addEventListener('reset', () => {
        if (disposed || es !== source) return;
        closeSource();
        setResets((n) => n + 1);
        const delay = resetJitterMs(jitterMax, rand) + throttle.record(clock());
        setState('loading_snapshot');
        restartLater(delay);
      });

      source.onerror = () => {
        if (disposed || es !== source) return;
        if (source.readyState === CLOSED) {
          // the browser gave up (for example HTTP 503): reload the snapshot with backoff
          closeSource();
          setError('stream closed by the server');
          setState('retry_wait');
          restartLater(retryDelayMs(attempt++, rand));
          return;
        }
        // native reconnection in progress; Last-Event-ID is sent by the browser
        setState(wasOpen ? 'reconnecting' : 'retry_wait');
      };
    };

    const loadSnapshot = async (): Promise<void> => {
      setState('loading_snapshot');
      try {
        const page = await api.snapshot(snapshotLimit);
        if (disposed) return;
        apply(page.items);
        cursor = page.cursor;
        setError(null);
        connect();
      } catch (err) {
        if (disposed) return;
        setError(describe(err));
        setState('retry_wait');
        restartLater(retryDelayMs(attempt++, rand));
      }
    };

    const resync = async (): Promise<void> => {
      try {
        let hasMore = true;
        let from = cursor;
        while (hasMore) {
          const page = await api.listSince(from, 'resync');
          if (disposed) return;
          apply(page.items);
          from = page.cursor;
          hasMore = page.hasMore;
        }
        cursor = Math.max(cursor, from);
      } catch (err) {
        if (!disposed) console.warn(`[pve-web] resync failed: ${describe(err)}`);
      }
    };

    void loadSnapshot();
    if (resyncSeconds > 0) {
      resyncTimer = setInterval(() => void resync(), resyncSeconds * 1000);
    }

    return () => {
      disposed = true;
      closeSource();
      if (restartTimer !== undefined) clearTimeout(restartTimer);
      if (resyncTimer !== undefined) clearInterval(resyncTimer);
    };
  }, [api, snapshotLimit, jitterMax, resyncSeconds, enabled]);

  const tickets = useMemo(() => sortedTickets(store), [store]);
  return { tickets, state, error, resets };
}
