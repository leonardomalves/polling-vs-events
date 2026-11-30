/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        cursor.ts
 * @description Parsing of numeric cursors (since, lastEventId, Last-Event-ID) and page limits; digits only.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

const CURSOR_RE = /^\d{1,15}$/;

/** Accepts only decimal integers >= 0 with at most 15 digits; anything else yields null. */
export function parseCursor(raw: unknown): number | null {
  if (typeof raw !== 'string' || !CURSOR_RE.test(raw)) return null;
  return Number(raw);
}

/** Page size: integer in 1..max. Absent (undefined) yields the default. */
export function parseLimit(raw: unknown, defaultLimit: number, maxLimit: number): number | null {
  if (raw === undefined) return defaultLimit;
  if (typeof raw !== 'string' || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= maxLimit ? n : null;
}

export type LastEventId = { kind: 'absent' } | { kind: 'ok'; value: number } | { kind: 'invalid' };

/** The Last-Event-ID header takes precedence over the lastEventId query parameter (docs/03, 4.3). */
export function selectLastEventId(header: unknown, query: unknown): LastEventId {
  const raw = header !== undefined ? header : query;
  if (raw === undefined) return { kind: 'absent' };
  const value = parseCursor(raw);
  return value === null ? { kind: 'invalid' } : { kind: 'ok', value };
}
