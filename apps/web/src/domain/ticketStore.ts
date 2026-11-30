/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticketStore.ts
 * @description Pure, immutable ticket store; applyTicket is idempotent and never regresses a ticket (RN-002, RF-011).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { Ticket } from './types';

export type TicketStore = ReadonlyMap<string, Ticket>;

export function emptyStore(): TicketStore {
  return new Map<string, Ticket>();
}

/**
 * Stores `ticket` only when no ticket with the same id exists or its `version` is greater than the stored one.
 * Duplicates, reordering and overlapping replays are therefore harmless. Returns the same reference when nothing
 * changes so that React can bail out of the render.
 */
export function applyTicket(store: TicketStore, ticket: Ticket): TicketStore {
  const current = store.get(ticket.id);
  if (current !== undefined && ticket.version <= current.version) return store;
  const next = new Map(store);
  next.set(ticket.id, ticket);
  return next;
}

/** Applies many tickets with a single copy of the map. Same result as folding applyTicket. */
export function applyTickets(store: TicketStore, tickets: readonly Ticket[]): TicketStore {
  let next: Map<string, Ticket> | null = null;
  for (const ticket of tickets) {
    const current = (next ?? store).get(ticket.id);
    if (current !== undefined && ticket.version <= current.version) continue;
    next ??= new Map(store);
    next.set(ticket.id, ticket);
  }
  return next ?? store;
}

/** Display order (UT-052): most recent change first; ties broken by id for a stable list. */
export function sortedTickets(store: TicketStore): Ticket[] {
  return [...store.values()].sort(
    (a, b) => b.changeSeq - a.changeSeq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
