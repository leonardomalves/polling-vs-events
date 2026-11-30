/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useTicketsFeed.ts
 * @description One hook that gives a ticket page everything it needs for its mode: API client, request counter, feed, delivery stats and the "loaded" flag.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo, useState } from 'react';
import type { WebConfig } from '../../domain/config';
import { createApi, type Api } from '../../lib/api';
import type { ClientState } from '../../lib/clientState';
import { config as defaultConfig } from '../../lib/config';
import { useRequestCounter, type RequestCounter } from '../../lib/requestCounter';
import { useDeliveryStats, type DeliveryFeed } from '../../lib/useDeliveryStats';
import { useTicketsEvents, type EventSourceLike } from '../../lib/useTicketsEvents';
import { useTicketsPolling, type TicketsFeed } from '../../lib/useTicketsPolling';
import type { Mode } from './ticketsView';

export interface TicketsFeedOptions {
  config?: WebConfig;
  fetchFn?: typeof fetch;
  createEventSource?: (url: string) => EventSourceLike;
}

export interface TicketsPageFeed {
  mode: Mode;
  feed: TicketsFeed;
  api: Api;
  counter: RequestCounter;
  /** True after the first snapshot and from then on (a later reset reloads silently). */
  loaded: boolean;
  delivery: DeliveryFeed;
  /** Polling interval in ms (polling mode only). */
  intervalMs: number | undefined;
}

/**
 * "Loaded" turns true once the state leaves loading_snapshot and stays true. It is state adjusted during
 * render (the pattern React documents for derived state), not a ref mutated while rendering.
 */
export function useEverLoaded(state: ClientState): boolean {
  const [loaded, setLoaded] = useState(state !== 'loading_snapshot');
  if (!loaded && state !== 'loading_snapshot') setLoaded(true);
  return loaded;
}

export function useTicketsFeed(mode: Mode, options: TicketsFeedOptions = {}): TicketsPageFeed {
  const cfg = options.config ?? defaultConfig;
  const { fetchFn, createEventSource } = options;
  // one counter and one API client per mounted page: each page starts counting from zero
  const counter = useRequestCounter();
  const api = useMemo(
    () =>
      createApi({
        baseUrl: cfg.apiBaseUrl,
        onRequest: counter.increment,
        ...(fetchFn === undefined ? {} : { fetchFn }),
      }),
    [cfg.apiBaseUrl, counter, fetchFn],
  );

  // both hooks are always called (rules of hooks); only the one of the active mode runs
  const polling = useTicketsPolling({
    api,
    intervalMs: cfg.pollingIntervalMs,
    snapshotLimit: cfg.snapshotLimit,
    enabled: mode === 'polling',
  });
  const events = useTicketsEvents({
    api,
    snapshotLimit: cfg.snapshotLimit,
    resetJitterMs: cfg.resetJitterMs,
    resyncSeconds: cfg.eventsResyncSeconds,
    enabled: mode === 'events',
    ...(createEventSource === undefined ? {} : { createEventSource }),
  });
  const feed: TicketsFeed = mode === 'polling' ? polling : events;

  const loaded = useEverLoaded(feed.state);
  const delivery = useDeliveryStats(feed.tickets, feed.state);
  return {
    mode,
    feed,
    api,
    counter,
    loaded,
    delivery,
    intervalMs: mode === 'polling' ? cfg.pollingIntervalMs : undefined,
  };
}
