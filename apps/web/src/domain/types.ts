/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        types.ts
 * @description Ticket and SSE payload types of the HTTP contract (docs/03, sections 2, 4 and 5) with runtime guards.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export const PRIORITIES = ['low', 'normal', 'high'] as const;

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];

export interface Ticket {
  id: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  version: number;
  changeSeq: number;
  createdAt: string;
  updatedAt: string;
}

export interface TicketPage {
  items: Ticket[];
  cursor: number;
  hasMore: boolean;
}

export interface TicketEvent {
  id: number;
  type: 'ticket.created' | 'ticket.updated';
  ticket: Ticket;
  emittedAt: number;
}

export interface ReadyData {
  replay: 'none' | 'replayed';
  replayed: number;
  floor: number;
}

export interface ResetData {
  reason: 'below_coverage_floor' | 'subscriber_gap';
  cursor: number;
}

export interface TicketCreateInput {
  title: string;
  description?: string;
  priority?: Priority;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

/** Returns the ticket when `value` has the contract shape, otherwise null. */
export function parseTicket(value: unknown): Ticket | null {
  if (!isObject(value)) return null;
  const { id, title, description, status, priority, version, changeSeq, createdAt, updatedAt } =
    value;
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof title !== 'string' ||
    typeof description !== 'string' ||
    !includes(STATUSES, status) ||
    !includes(PRIORITIES, priority) ||
    !isPositiveInt(version) ||
    !isPositiveInt(changeSeq) ||
    typeof createdAt !== 'string' ||
    typeof updatedAt !== 'string'
  ) {
    return null;
  }
  return { id, title, description, status, priority, version, changeSeq, createdAt, updatedAt };
}

export function parseTicketPage(value: unknown): TicketPage | null {
  if (!isObject(value)) return null;
  const { items, cursor, hasMore } = value;
  if (!Array.isArray(items) || !isNonNegativeInt(cursor) || typeof hasMore !== 'boolean') {
    return null;
  }
  const parsed: Ticket[] = [];
  for (const raw of items) {
    const ticket = parseTicket(raw);
    if (ticket === null) return null;
    parsed.push(ticket);
  }
  return { items: parsed, cursor, hasMore };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Parses the `data:` of an SSE `ticket` frame. Malformed frames yield null and are ignored. */
export function parseTicketEvent(text: string): TicketEvent | null {
  const value = parseJson(text);
  if (!isObject(value)) return null;
  const ticket = parseTicket(value['ticket']);
  const { id, type, emittedAt } = value;
  if (
    ticket === null ||
    !isPositiveInt(id) ||
    (type !== 'ticket.created' && type !== 'ticket.updated') ||
    typeof emittedAt !== 'number'
  ) {
    return null;
  }
  return { id, type, ticket, emittedAt };
}

export function parseReadyData(text: string): ReadyData | null {
  const value = parseJson(text);
  if (!isObject(value)) return null;
  const { replay, replayed, floor } = value;
  if (
    (replay !== 'none' && replay !== 'replayed') ||
    !isNonNegativeInt(replayed) ||
    !isNonNegativeInt(floor)
  ) {
    return null;
  }
  return { replay, replayed, floor };
}

/** A malformed `reset` still has to trigger a reload, so the caller treats null as "reset anyway". */
export function parseResetData(text: string): ResetData | null {
  const value = parseJson(text);
  if (!isObject(value)) return null;
  const { reason, cursor } = value;
  if (
    (reason !== 'below_coverage_floor' && reason !== 'subscriber_gap') ||
    !isNonNegativeInt(cursor)
  ) {
    return null;
  }
  return { reason, cursor };
}
