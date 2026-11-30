/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        common.ts
 * @description Shared client-side logic of both harness modes: per-version apply rule, one latency formula, counters and snapshot load.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { request } from 'undici';
import type { Dispatcher } from 'undici';
import { sleep, trimBase } from '../http.js';

/** Ticket fields the harness needs (docs/03 section 2, schema `Ticket`). */
export interface TicketLike {
  id: string;
  version: number;
  changeSeq: number;
  updatedAt: string;
}

export interface TicketPageLike {
  items: TicketLike[];
  cursor: number;
  hasMore: boolean;
}

/** Growable store of latency samples (milliseconds), only for versions with `updatedAt` at or after the window start. */
export class LatencyRecorder {
  private buf = new Float64Array(1024);
  private n = 0;
  private windowStartMs: number | null = null;

  /** Samples are recorded only after the window start is set. */
  setWindowStart(startMs: number): void {
    this.windowStartMs = startMs;
  }

  get count(): number {
    return this.n;
  }

  /** Same formula for both modes: receipt instant minus `updatedAt` (docs/03 section 9.2). Returns true if recorded. */
  record(receivedAtMs: number, updatedAtMs: number): boolean {
    if (
      this.windowStartMs === null ||
      Number.isNaN(updatedAtMs) ||
      updatedAtMs < this.windowStartMs
    ) {
      return false;
    }
    if (this.n === this.buf.length) {
      const bigger = new Float64Array(this.buf.length * 2);
      bigger.set(this.buf);
      this.buf = bigger;
    }
    this.buf[this.n++] = receivedAtMs - updatedAtMs;
    return true;
  }

  /** Copy of the recorded samples. */
  snapshot(): Float64Array {
    return this.buf.slice(0, this.n);
  }
}

export interface ClientCounters {
  connected: number;
  calls: number;
  serverErrors: number;
  networkErrors: number;
  resets: number;
  reconnects: number;
  delivered: number;
}

export const newCounters = (): ClientCounters => ({
  connected: 0,
  calls: 0,
  serverErrors: 0,
  networkErrors: 0,
  resets: 0,
  reconnects: 0,
  delivered: 0,
});

/** What every simulated client keeps: the highest `version` per ticket id (RF-011) and its cursor. */
export interface ClientState {
  index: number;
  versions: Map<string, number>;
  cursor: number;
}

export const newClientState = (index: number): ClientState => ({
  index,
  versions: new Map(),
  cursor: 0,
});

export interface ClientContext {
  apiUrl: string;
  dispatcher: Dispatcher;
  recorder: LatencyRecorder;
  counters: ClientCounters;
  signal: AbortSignal;
  /** Clock used for the receipt instant; one clock for both modes. */
  now: () => number;
  /** Uniform float in [0, 1); injected so tests are deterministic. */
  random: () => number;
  /** `limit` of the snapshot request. */
  snapshotLimit: number;
}

/**
 * Applies a ticket following RF-011: stored only if unknown or with a greater `version`.
 * Returns true when it was new information (and, if `receivedAtMs` is given, records the latency).
 */
export function applyTicket(
  ctx: ClientContext,
  state: ClientState,
  ticket: TicketLike,
  receivedAtMs: number | null,
): boolean {
  const local = state.versions.get(ticket.id);
  if (local !== undefined && ticket.version <= local) return false;
  state.versions.set(ticket.id, ticket.version);
  if (receivedAtMs !== null) {
    ctx.counters.delivered++;
    ctx.recorder.record(receivedAtMs, Date.parse(ticket.updatedAt));
  }
  return true;
}

/** Wait that resolves early (without throwing) when the signal aborts. */
export async function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return;
  await Promise.race([
    sleep(ms),
    new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    ),
  ]);
}

/** Records the outcome of an HTTP status in the counters. */
export function countStatus(ctx: ClientContext, status: number): void {
  ctx.counters.calls++;
  if (status >= 500) ctx.counters.serverErrors++;
}

function isPage(v: unknown): v is TicketPageLike {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    Array.isArray(o['items']) &&
    typeof o['cursor'] === 'number' &&
    typeof o['hasMore'] === 'boolean'
  );
}

/** One page request; throws on network failure; returns null for non-200 or malformed bodies after counting them. */
export async function fetchPage(
  ctx: ClientContext,
  pathAndQuery: string,
): Promise<TicketPageLike | null> {
  try {
    const res = await request(`${trimBase(ctx.apiUrl)}${pathAndQuery}`, {
      method: 'GET',
      dispatcher: ctx.dispatcher,
      signal: ctx.signal,
      headersTimeout: 30_000,
      bodyTimeout: 30_000,
    });
    countStatus(ctx, res.statusCode);
    const text = await res.body.text();
    if (res.statusCode !== 200) return null;
    const parsed: unknown = JSON.parse(text);
    return isPage(parsed) ? parsed : null;
  } catch (err) {
    if (ctx.signal.aborted) return null;
    ctx.counters.networkErrors++;
    void err;
    return null;
  }
}

/**
 * Loads the snapshot (`GET /tickets?limit=N`) with retry and backoff until it succeeds or the signal aborts.
 * Fills the state and sets the cursor; snapshot items do not count as deliveries.
 */
export async function loadSnapshot(ctx: ClientContext, state: ClientState): Promise<boolean> {
  let backoff = 250;
  while (!ctx.signal.aborted) {
    const page = await fetchPage(ctx, `/tickets?limit=${ctx.snapshotLimit}`);
    if (page) {
      for (const t of page.items) applyTicket(ctx, state, t, null);
      state.cursor = page.cursor;
      return true;
    }
    await abortableSleep(backoff + Math.floor(ctx.random() * 250), ctx.signal);
    backoff = Math.min(backoff * 2, 3000);
  }
  return false;
}
