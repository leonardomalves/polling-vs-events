/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sseFrame.ts
 * @description Serialization of SSE frames (retry, ready, ticket, reset, heartbeat) per docs/03, section 4.2.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { TicketEvent } from './ticket.js';

export type ResetReason = 'below_coverage_floor' | 'subscriber_gap';

export interface ReadyPayload {
  replay: 'none' | 'replayed';
  replayed: number;
  floor: number;
}

/** Comment frame; ignored by EventSource, keeps proxies open and exposes dead sockets. */
export const HEARTBEAT_FRAME = ': hb\n\n';

export function encodeRetry(retryMs: number): string {
  return `retry: ${retryMs}\n\n`;
}

export function encodeReady(payload: ReadyPayload): string {
  return `event: ready\ndata: ${JSON.stringify({
    replay: payload.replay,
    replayed: payload.replayed,
    floor: payload.floor,
  })}\n\n`;
}

/** JSON.stringify never emits raw line breaks, so a single data line is always enough. */
export function encodeTicketFrame(event: TicketEvent): string {
  return `id: ${event.id}\nevent: ticket\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Reset deliberately carries no id: it must not advance the browser's lastEventId. */
export function encodeReset(reason: ResetReason, cursor: number): string {
  return `event: reset\ndata: ${JSON.stringify({ reason, cursor })}\n\n`;
}
