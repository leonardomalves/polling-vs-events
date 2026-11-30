/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        helpers.ts
 * @description Test doubles: ticket factory, fake EventSource and a scripted Api.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { vi, type Mock } from 'vitest';
import type { Ticket, TicketEvent, TicketPage } from '../domain/types';
import type { Api } from '../lib/api';
import type { EventSourceLike } from '../lib/useTicketsEvents';

export function makeTicket(over: Partial<Ticket> & Pick<Ticket, 'id'>): Ticket {
  const version = over.version ?? 1;
  return {
    title: `ticket ${over.id}@${version}`,
    description: '',
    status: 'open',
    priority: 'normal',
    version,
    changeSeq: version,
    createdAt: '2026-11-29T12:00:00.000Z',
    updatedAt: '2026-11-29T12:00:00.000Z',
    ...over,
  };
}

export function page(items: Ticket[], cursor?: number, hasMore = false): TicketPage {
  const last = items.reduce((max, t) => Math.max(max, t.changeSeq), 0);
  return { items, cursor: cursor ?? last, hasMore };
}

export function eventFor(ticket: Ticket, type: TicketEvent['type'] = 'ticket.updated'): string {
  const event: TicketEvent = { id: ticket.changeSeq, type, ticket, emittedAt: 1_795_953_609_875 };
  return JSON.stringify(event);
}

type Listener = (event: MessageEvent<string>) => void;

export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];
  static reset(): void {
    FakeEventSource.instances = [];
  }
  static get last(): FakeEventSource {
    const last = FakeEventSource.instances.at(-1);
    if (last === undefined) throw new Error('no EventSource was created');
    return last;
  }

  readyState = 0;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  readonly url: string;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  /** Delivers a named SSE event, as the browser does for `event: <type>` frames. */
  emit(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }

  open(): void {
    this.readyState = 1;
    this.emit('ready', JSON.stringify({ replay: 'none', replayed: 0, floor: 0 }));
  }

  /** Browser-style error while it keeps retrying by itself (readyState CONNECTING). */
  dropAndRetry(): void {
    this.readyState = 0;
    this.onerror?.(new Event('error'));
  }

  /** Browser-style fatal error (readyState CLOSED, for example after HTTP 503). */
  fail(): void {
    this.readyState = 2;
    this.onerror?.(new Event('error'));
  }
}

export interface FakeApi extends Api {
  snapshot: Mock<Api['snapshot']>;
  listSince: Mock<Api['listSince']>;
  createTicket: Mock<Api['createTicket']>;
  noteStreamOpen: Mock<Api['noteStreamOpen']>;
}

export function fakeApi(): FakeApi {
  return {
    snapshot: vi.fn<Api['snapshot']>(() => Promise.resolve(page([]))),
    listSince: vi.fn<Api['listSince']>((since) => Promise.resolve(page([], since))),
    createTicket: vi.fn<Api['createTicket']>(() => Promise.reject(new Error('not scripted'))),
    streamUrl: (cursor) => `http://api.test/stream?lastEventId=${cursor}`,
    noteStreamOpen: vi.fn<Api['noteStreamOpen']>(),
  };
}
