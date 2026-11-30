/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        factories.ts
 * @description Deterministic test factories: makeTicket and makeEvent.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { Ticket, TicketEvent } from '../../src/domain/ticket.js';

export function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const changeSeq = overrides.changeSeq ?? 1;
  return {
    id: '0b6c3c1e-1f8e-4b0e-9e53-5f7c1c3b2a10',
    title: 'Falha no login',
    description: '',
    status: 'open',
    priority: 'normal',
    version: 1,
    changeSeq,
    createdAt: '2026-11-29T12:00:00.123Z',
    updatedAt: '2026-11-29T12:00:00.123Z',
    ...overrides,
  };
}

export function makeEvent(id: number, overrides: Partial<TicketEvent> = {}): TicketEvent {
  return {
    id,
    type: 'ticket.updated',
    ticket: makeTicket({ changeSeq: id }),
    emittedAt: 0,
    ...overrides,
  };
}
