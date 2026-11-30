/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticket.ts
 * @description Ticket types, RN-007 status transitions, input validation and event validation (pure, no I/O).
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export const PRIORITIES = ['low', 'normal', 'high'] as const;
export const EVENT_TYPES = ['ticket.created', 'ticket.updated'] as const;

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type EventType = (typeof EVENT_TYPES)[number];

export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 2000;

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

export interface TicketEvent {
  id: number;
  type: EventType;
  ticket: Ticket;
  emittedAt: number;
}

export type ReplayResult =
  | { kind: 'replay'; events: TicketEvent[] }
  | { kind: 'reset'; reason: 'below_coverage_floor'; cursor: number };

export interface ReplayStore {
  push(event: TicketEvent): void;
  since(lastId: number): ReplayResult;
  raiseFloor(id: number): void;
  readonly coverageFloorId: number;
  readonly size: number;
}

export interface EventPublisher {
  publish(event: TicketEvent): Promise<void>;
}

/** RN-007: allowed status transitions (a PATCH with the same status is not a transition). */
export const ALLOWED_TRANSITIONS: Readonly<Record<Status, readonly Status[]>> = {
  open: ['in_progress', 'closed'],
  in_progress: ['resolved', 'open', 'closed'],
  resolved: ['closed', 'open'],
  closed: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return from === to || ALLOWED_TRANSITIONS[from].includes(to);
}

export interface FieldError {
  path: string;
  message: string;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

export interface TicketCreate {
  title: string;
  description: string;
  status: Status;
  priority: Priority;
}

export interface TicketPatch {
  title?: string;
  description?: string;
  status?: Status;
  priority?: Priority;
  expectedVersion?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Length in code points, the same unit as Postgres char_length. */
function charLength(value: string): number {
  return Array.from(value).length;
}

function checkText(
  errors: FieldError[],
  path: string,
  value: unknown,
  min: number,
  max: number,
): value is string {
  if (typeof value !== 'string') {
    errors.push({ path, message: 'must be a string' });
    return false;
  }
  if (value.includes('\u0000')) {
    errors.push({ path, message: 'must not contain NUL characters' });
    return false;
  }
  const len = charLength(value);
  if (len < min || len > max) {
    errors.push({ path, message: `length must be between ${min} and ${max}` });
    return false;
  }
  return true;
}

function checkEnum<T extends string>(
  errors: FieldError[],
  path: string,
  value: unknown,
  allowed: readonly T[],
): value is T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    errors.push({ path, message: `must be one of: ${allowed.join(', ')}` });
    return false;
  }
  return true;
}

function rejectUnknown(errors: FieldError[], body: Record<string, unknown>, known: string[]): void {
  for (const key of Object.keys(body)) {
    if (!known.includes(key)) errors.push({ path: `body.${key}`, message: 'unknown field' });
  }
}

export function validateCreate(body: unknown): Validation<TicketCreate> {
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'must be an object' }] };
  }
  const errors: FieldError[] = [];
  rejectUnknown(errors, body, ['title', 'description', 'status', 'priority']);

  let title = '';
  if (!('title' in body)) errors.push({ path: 'body.title', message: 'is required' });
  else if (checkText(errors, 'body.title', body.title, 1, TITLE_MAX)) title = body.title;

  let description = '';
  if (
    body.description !== undefined &&
    checkText(errors, 'body.description', body.description, 0, DESCRIPTION_MAX)
  ) {
    description = body.description;
  }
  let status: Status = 'open';
  if (body.status !== undefined && checkEnum(errors, 'body.status', body.status, STATUSES)) {
    status = body.status;
  }
  let priority: Priority = 'normal';
  if (
    body.priority !== undefined &&
    checkEnum(errors, 'body.priority', body.priority, PRIORITIES)
  ) {
    priority = body.priority;
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { title, description, status, priority } };
}

export function validateUpdate(body: unknown): Validation<TicketPatch> {
  if (!isRecord(body)) {
    return { ok: false, errors: [{ path: 'body', message: 'must be an object' }] };
  }
  const errors: FieldError[] = [];
  rejectUnknown(errors, body, ['title', 'description', 'status', 'priority', 'expectedVersion']);
  if (Object.keys(body).length === 0) {
    errors.push({ path: 'body', message: 'must have at least one property' });
  }
  const patch: TicketPatch = {};
  if (body.title !== undefined && checkText(errors, 'body.title', body.title, 1, TITLE_MAX)) {
    patch.title = body.title;
  }
  if (
    body.description !== undefined &&
    checkText(errors, 'body.description', body.description, 0, DESCRIPTION_MAX)
  ) {
    patch.description = body.description;
  }
  if (body.status !== undefined && checkEnum(errors, 'body.status', body.status, STATUSES)) {
    patch.status = body.status;
  }
  if (
    body.priority !== undefined &&
    checkEnum(errors, 'body.priority', body.priority, PRIORITIES)
  ) {
    patch.priority = body.priority;
  }
  if (body.expectedVersion !== undefined) {
    const v = body.expectedVersion;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 2_147_483_647) {
      errors.push({ path: 'body.expectedVersion', message: 'must be an integer >= 1' });
    } else {
      patch.expectedVersion = v;
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: patch };
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/**
 * Structural validation of a message received from the events channel (docs/03, section 5.2).
 * Returns null for anything that does not match the TicketEvent contract.
 */
export function parseTicketEvent(raw: unknown): TicketEvent | null {
  if (!isRecord(raw) || !isRecord(raw.ticket)) return null;
  const t = raw.ticket;
  if (!isPositiveInt(raw.id)) return null;
  if (!(EVENT_TYPES as readonly unknown[]).includes(raw.type)) return null;
  if (typeof raw.emittedAt !== 'number' || !Number.isSafeInteger(raw.emittedAt)) return null;
  if (!isUuid(t.id)) return null;
  if (typeof t.title !== 'string') return null;
  if (charLength(t.title) < 1 || charLength(t.title) > TITLE_MAX) return null;
  if (typeof t.description !== 'string' || charLength(t.description) > DESCRIPTION_MAX) return null;
  if (!(STATUSES as readonly unknown[]).includes(t.status)) return null;
  if (!(PRIORITIES as readonly unknown[]).includes(t.priority)) return null;
  if (!isPositiveInt(t.version) || !isPositiveInt(t.changeSeq)) return null;
  if (t.changeSeq !== raw.id) return null;
  if (!isIsoDate(t.createdAt) || !isIsoDate(t.updatedAt)) return null;
  return {
    id: raw.id,
    type: raw.type as EventType,
    emittedAt: raw.emittedAt,
    ticket: {
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status as Status,
      priority: t.priority as Priority,
      version: t.version,
      changeSeq: t.changeSeq,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    },
  };
}
