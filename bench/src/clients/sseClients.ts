/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sseClients.ts
 * @description Simulated SSE client (docs/03 sections 4 and 7.8): snapshot, streaming read via undici, reconnect and reset with jitter.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { request } from 'undici';
import { SseParser } from './sseParser.js';
import type { SseFrame } from './sseParser.js';
import { abortableSleep, applyTicket, countStatus, loadSnapshot } from './common.js';
import type { ClientContext, ClientState, TicketLike } from './common.js';
import { trimBase } from '../http.js';

export interface SseOptions {
  /** Delay before the first snapshot (connection ramp). */
  startDelayMs: number;
  /** Jitter upper bound after a `reset`, applied before reloading the snapshot (docs/03 7.8). */
  resetJitterMs: number;
  /** Fallback reconnect delay when the stream did not announce `retry:`. */
  defaultRetryMs?: number;
}

interface StreamOutcome {
  kind: 'reset' | 'closed' | 'rejected' | 'aborted';
  retryAfterMs?: number;
}

function parseTicketEvent(frame: SseFrame): { ticket: TicketLike; id: number } | null {
  try {
    const ev = JSON.parse(frame.data) as { id?: unknown; ticket?: TicketLike };
    if (!ev.ticket || typeof ev.ticket.id !== 'string') return null;
    const id = typeof ev.id === 'number' ? ev.id : ev.ticket.changeSeq;
    return { ticket: ev.ticket, id };
  } catch {
    return null;
  }
}

/**
 * Runs one SSE client until the context signal aborts:
 * snapshot -> `GET /stream?lastEventId=cursor` -> live events; on `reset` waits a uniform jitter and reloads the snapshot;
 * on disconnection reconnects after `retry` with `Last-Event-ID`.
 */
export async function runSseClient(
  ctx: ClientContext,
  state: ClientState,
  opts: SseOptions,
): Promise<void> {
  await abortableSleep(opts.startDelayMs, ctx.signal);
  if (ctx.signal.aborted) return;
  let retryMs = opts.defaultRetryMs ?? 2000;
  let lastEventId: number | null = null; // null: first connection after a snapshot, use the query parameter
  let needSnapshot = true;

  while (!ctx.signal.aborted) {
    if (needSnapshot) {
      if (!(await loadSnapshot(ctx, state))) return;
      lastEventId = null;
      needSnapshot = false;
    }
    const outcome = await streamOnce(
      ctx,
      state,
      lastEventId,
      (ms) => {
        retryMs = ms;
      },
      (id) => {
        lastEventId = id;
      },
    );
    if (outcome.kind === 'aborted') return;
    if (outcome.kind === 'reset') {
      ctx.counters.resets++;
      await abortableSleep(Math.floor(ctx.random() * opts.resetJitterMs), ctx.signal);
      needSnapshot = true;
      continue;
    }
    ctx.counters.reconnects++;
    const wait = outcome.retryAfterMs ?? retryMs;
    await abortableSleep(wait + Math.floor(ctx.random() * Math.min(500, wait / 4 + 1)), ctx.signal);
  }
}

async function streamOnce(
  ctx: ClientContext,
  state: ClientState,
  lastEventId: number | null,
  onRetry: (ms: number) => void,
  onEventId: (id: number) => void,
): Promise<StreamOutcome> {
  const decoder = new TextDecoder();
  const parser = new SseParser();
  let connected = false;
  const query = lastEventId === null ? `?lastEventId=${state.cursor}` : '';
  const headers: Record<string, string> = {
    accept: 'text/event-stream',
    'cache-control': 'no-cache',
  };
  if (lastEventId !== null) headers['last-event-id'] = String(lastEventId);
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  ctx.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await request(`${trimBase(ctx.apiUrl)}/stream${query}`, {
      method: 'GET',
      headers,
      dispatcher: ctx.dispatcher,
      signal: controller.signal,
      headersTimeout: 30_000,
      bodyTimeout: 0,
    });
    countStatus(ctx, res.statusCode);
    if (res.statusCode !== 200) {
      await res.body.text().catch(() => '');
      const ra = Number(res.headers['retry-after']);
      return {
        kind: 'rejected',
        ...(Number.isFinite(ra) && ra > 0 ? { retryAfterMs: ra * 1000 } : {}),
      };
    }
    for await (const chunk of res.body) {
      const text = decoder.decode(chunk as Uint8Array, { stream: true });
      for (const frame of parser.feed(text)) {
        if (frame.retry !== undefined) onRetry(frame.retry);
        if (frame.event === 'ready') {
          if (!connected) {
            connected = true;
            ctx.counters.connected++;
          }
        } else if (frame.event === 'ticket') {
          const parsed = parseTicketEvent(frame);
          if (parsed) {
            applyTicket(ctx, state, parsed.ticket, ctx.now());
            if (parsed.id > state.cursor) state.cursor = parsed.id;
            onEventId(parsed.id);
          }
        } else if (frame.event === 'reset') {
          controller.abort();
          return { kind: 'reset' };
        }
      }
    }
    return { kind: 'closed' };
  } catch (err) {
    if (ctx.signal.aborted) return { kind: 'aborted' };
    if (controller.signal.aborted) return { kind: 'reset' };
    ctx.counters.networkErrors++;
    void err;
    return { kind: 'closed' };
  } finally {
    if (connected) ctx.counters.connected--;
    ctx.signal.removeEventListener('abort', onAbort);
  }
}
