/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        pollingClients.ts
 * @description Simulated polling client (docs/03 section 7.7): snapshot, uniform initial delay, GET /tickets?since=cursor every interval.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { abortableSleep, applyTicket, fetchPage, loadSnapshot } from './common.js';
import type { ClientContext, ClientState } from './common.js';

export interface PollingOptions {
  /** Delay before the first snapshot (connection ramp). */
  startDelayMs: number;
  pollIntervalMs: number;
}

/**
 * Runs one polling client until the context signal aborts.
 * After the snapshot the first poll waits a uniform delay in [0, interval) to desynchronize clients
 * (realistic traffic, not a burst); later polls follow a fixed schedule without drift accumulation.
 */
export async function runPollingClient(
  ctx: ClientContext,
  state: ClientState,
  opts: PollingOptions,
): Promise<void> {
  await abortableSleep(opts.startDelayMs, ctx.signal);
  if (ctx.signal.aborted) return;
  if (!(await loadSnapshot(ctx, state))) return;
  ctx.counters.connected++;
  try {
    let nextAt = ctx.now() + ctx.random() * opts.pollIntervalMs;
    while (!ctx.signal.aborted) {
      await abortableSleep(nextAt - ctx.now(), ctx.signal);
      if (ctx.signal.aborted) break;
      await pollOnce(ctx, state);
      nextAt += opts.pollIntervalMs;
      const now = ctx.now();
      if (nextAt < now) nextAt = now; // fell behind: do not burst to catch up
    }
  } finally {
    ctx.counters.connected--;
  }
}

/** One poll with the immediate repeat while `hasMore` is true. */
export async function pollOnce(ctx: ClientContext, state: ClientState): Promise<void> {
  for (;;) {
    const page = await fetchPage(ctx, `/tickets?since=${state.cursor}`);
    if (!page) return;
    const receivedAt = ctx.now();
    for (const t of page.items) applyTicket(ctx, state, t, receivedAt);
    state.cursor = page.cursor;
    if (!page.hasMore || ctx.signal.aborted) return;
  }
}
