/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        api.ts
 * @description Typed HTTP client for GET/POST /tickets and the /stream URL; every call is reported to the request counter.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import {
  parseTicket,
  parseTicketPage,
  type Ticket,
  type TicketCreateInput,
  type TicketPage,
} from '../domain/types';
import type { RequestKind } from './requestCounter';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface Api {
  snapshot(limit: number): Promise<TicketPage>;
  listSince(since: number, kind?: 'poll' | 'resync'): Promise<TicketPage>;
  createTicket(input: TicketCreateInput): Promise<Ticket>;
  streamUrl(cursor: number): string;
  /** Called by the events hook when it opens an EventSource, which is one HTTP request. */
  noteStreamOpen(): void;
}

export interface ApiOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  onRequest?: (kind: RequestKind) => void;
}

async function problemFrom(res: Response): Promise<ApiError> {
  let code: string | undefined;
  let detail = '';
  try {
    const body: unknown = await res.json();
    if (typeof body === 'object' && body !== null) {
      const record = body as Record<string, unknown>;
      if (typeof record['code'] === 'string') code = record['code'];
      if (typeof record['detail'] === 'string') detail = record['detail'];
    }
  } catch {
    // body is not JSON; the status line is enough
  }
  return new ApiError(`HTTP ${res.status}${detail === '' ? '' : `: ${detail}`}`, res.status, code);
}

export function createApi(options: ApiOptions): Api {
  const base = options.baseUrl.replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const note = options.onRequest ?? (() => undefined);

  async function getPage(path: string, kind: RequestKind): Promise<TicketPage> {
    note(kind);
    // RF-014: only the rare resync names its kind, so the server can count it apart from polling
    const headers: Record<string, string> = { accept: 'application/json' };
    if (kind === 'resync') headers['x-pve-kind'] = 'resync';
    const res = await fetchFn(`${base}${path}`, { headers });
    if (!res.ok) throw await problemFrom(res);
    const page = parseTicketPage(await res.json());
    if (page === null)
      throw new ApiError('Unexpected response shape from GET /tickets', res.status);
    return page;
  }

  return {
    snapshot: (limit) => getPage(`/tickets?limit=${limit}`, 'snapshot'),
    listSince: (since, kind = 'poll') => getPage(`/tickets?since=${since}`, kind),
    async createTicket(input) {
      note('write');
      const res = await fetchFn(`${base}/tickets`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw await problemFrom(res);
      const ticket = parseTicket(await res.json());
      if (ticket === null)
        throw new ApiError('Unexpected response shape from POST /tickets', res.status);
      return ticket;
    },
    streamUrl: (cursor) => `${base}/stream?lastEventId=${cursor}`,
    noteStreamOpen: () => note('stream'),
  };
}
