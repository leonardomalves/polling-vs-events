/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        fakeApi.ts
 * @description In-memory HTTP server simulating the docs/03 contract (REST and SSE) with query counters, for harness and orchestrator tests.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';

interface FakeTicket {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  version: number;
  changeSeq: number;
  createdAt: string;
  updatedAt: string;
}

export interface FakeApiOptions {
  /** Reject SSE connections beyond this number with 503 and Retry-After. */
  maxSse?: number;
  /** Send `reset` on every connection whose `lastEventId` is below this value (0 disables). */
  resetBelow?: number;
  /** Close the SSE connection after sending this many ticket frames (0 disables). */
  closeAfterEvents?: number;
  /** Interface to bind (default 127.0.0.1). */
  host?: string;
  /** Respond 500 to GET /tickets while true. */
  failReads?: () => boolean;
}

export class FakeApi {
  readonly tickets = new Map<string, FakeTicket>();
  seq = 0;
  reads = 0;
  writes = 0;
  sseConnections = 0;
  sseOpen = 0;
  resetsSent = 0;
  /** Chaos switches: Redis subscriber state, failed publishes and a database outage. */
  subscriberUp = 1;
  publishErrors = 0;
  dbDown = false;
  readonly sseRequests: Array<{ query: string; lastEventIdHeader: string | undefined }> = [];
  private readonly subscribers = new Set<ServerResponse>();
  private server: Server | null = null;
  url = '';

  constructor(private readonly opts: FakeApiOptions = {}) {}

  async start(): Promise<void> {
    this.server = createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve) =>
      this.server?.listen(0, this.opts.host ?? '127.0.0.1', resolve),
    );
    this.url = `http://127.0.0.1:${(this.server?.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    for (const s of this.subscribers) s.destroy();
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  clear(): void {
    this.tickets.clear();
    this.reads = 0;
    this.writes = 0;
  }

  /** Inserts or updates directly (also used as the "seed"), without broadcasting. */
  seedTicket(title: string): FakeTicket {
    return this.upsert(undefined, { title });
  }

  private upsert(id: string | undefined, patch: Partial<FakeTicket>): FakeTicket {
    const now = new Date().toISOString();
    const existing = id ? this.tickets.get(id) : undefined;
    const t: FakeTicket = existing
      ? {
          ...existing,
          ...patch,
          version: existing.version + 1,
          changeSeq: ++this.seq,
          updatedAt: now,
        }
      : {
          id: randomUUID(),
          title: 'x',
          description: '',
          status: 'open',
          priority: 'normal',
          ...patch,
          version: 1,
          changeSeq: ++this.seq,
          createdAt: now,
          updatedAt: now,
        };
    this.tickets.set(t.id, t);
    return t;
  }

  private broadcast(t: FakeTicket, type: string): void {
    const frame = `id: ${t.changeSeq}\nevent: ticket\ndata: ${JSON.stringify({ id: t.changeSeq, type, ticket: t, emittedAt: Date.now() })}\n\n`;
    for (const s of this.subscribers) s.write(frame);
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    if (req.method === 'GET' && path === '/readyz') {
      return this.dbDown
        ? this.json(res, 503, { status: 'degraded' })
        : this.json(res, 200, { status: 'ok' });
    }
    if (this.dbDown && path.startsWith('/tickets')) {
      return this.json(res, 503, { code: 'dependency_unavailable' });
    }
    if (req.method === 'GET' && path === '/metrics') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(
        `db_queries_total{op="read"} ${this.reads}\ndb_queries_total{op="write"} ${this.writes}\n` +
          `redis_subscriber_connected ${this.subscriberUp}\n` +
          `events_published_total{result="error"} ${this.publishErrors}\n`,
      );
      return;
    }
    if (req.method === 'GET' && path === '/tickets') {
      if (this.opts.failReads?.()) return this.json(res, 500, { code: 'internal_error' });
      this.reads++;
      const limit = Number(url.searchParams.get('limit') ?? 100);
      const sinceRaw = url.searchParams.get('since');
      const all = [...this.tickets.values()].sort((a, b) => a.changeSeq - b.changeSeq);
      if (sinceRaw === null) {
        const items = all.slice(-limit);
        return this.json(res, 200, {
          items,
          cursor: items.length ? (items[items.length - 1] as FakeTicket).changeSeq : 0,
          hasMore: false,
        });
      }
      const since = Number(sinceRaw);
      const after = all.filter((t) => t.changeSeq > since);
      const items = after.slice(0, limit);
      return this.json(res, 200, {
        items,
        cursor: items.length ? (items[items.length - 1] as FakeTicket).changeSeq : since,
        hasMore: after.length > items.length,
      });
    }
    if (req.method === 'POST' && path === '/tickets') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        this.writes++;
        const t = this.upsert(undefined, JSON.parse(body) as Partial<FakeTicket>);
        if (this.subscriberUp) this.broadcast(t, 'ticket.created');
        else this.publishErrors++;
        this.json(res, 201, t);
      });
      return;
    }
    if (req.method === 'PATCH' && path.startsWith('/tickets/')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        this.writes++;
        const id = path.slice('/tickets/'.length);
        if (!this.tickets.has(id)) return this.json(res, 404, { code: 'not_found' });
        const t = this.upsert(id, JSON.parse(body) as Partial<FakeTicket>);
        if (this.subscriberUp) this.broadcast(t, 'ticket.updated');
        else this.publishErrors++;
        this.json(res, 200, t);
      });
      return;
    }
    if (req.method === 'GET' && path === '/stream') {
      this.sseConnections++;
      const header = req.headers['last-event-id'];
      this.sseRequests.push({
        query: url.search,
        lastEventIdHeader: Array.isArray(header) ? header[0] : header,
      });
      if (this.opts.maxSse !== undefined && this.sseOpen >= this.opts.maxSse) {
        res.writeHead(503, { 'content-type': 'application/problem+json', 'retry-after': '1' });
        res.end(JSON.stringify({ code: 'sse_capacity_exceeded' }));
        return;
      }
      const lastId = Number(header ?? url.searchParams.get('lastEventId') ?? -1);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('retry: 200\n\n');
      if (this.opts.resetBelow && lastId < this.opts.resetBelow) {
        this.resetsSent++;
        res.write(`event: reset\ndata: {"reason":"below_coverage_floor","cursor":${this.seq}}\n\n`);
        res.end();
        return;
      }
      res.write('event: ready\ndata: {"replay":"none","replayed":0,"floor":0}\n\n');
      // replay what the client missed
      let sent = 0;
      for (const t of [...this.tickets.values()].sort((a, b) => a.changeSeq - b.changeSeq)) {
        if (lastId >= 0 && t.changeSeq > lastId) {
          res.write(
            `id: ${t.changeSeq}\nevent: ticket\ndata: ${JSON.stringify({ id: t.changeSeq, type: 'ticket.updated', ticket: t, emittedAt: Date.now() })}\n\n`,
          );
          sent++;
        }
      }
      void sent;
      this.sseOpen++;
      this.subscribers.add(res);
      res.on('close', () => {
        this.sseOpen--;
        this.subscribers.delete(res);
      });
      return;
    }
    this.json(res, 404, { code: 'not_found' });
  }

  /** Writes a ticket as the API would (used by tests), broadcasting to SSE clients. */
  write(title: string): FakeTicket {
    this.writes++;
    const t = this.upsert(undefined, { title });
    this.broadcast(t, 'ticket.created');
    return t;
  }

  /** Sends `reset` to every open stream (as the API does after a subscriber gap). */
  broadcastReset(): void {
    for (const s of this.subscribers) {
      this.resetsSent++;
      s.write(`event: reset
data: {"reason":"subscriber_gap","cursor":${this.seq}}

`);
    }
  }

  /** Closes every open SSE connection from the server side. */
  dropStreams(): void {
    for (const s of this.subscribers) s.end();
  }
}
