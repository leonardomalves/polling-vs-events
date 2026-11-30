/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        kind.ts
 * @description Closed list of the `kind` metric label (RF-014) and its derivation from HTTP requests and named queries.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

/** Closed list; anything outside it never reaches a label, which bounds the cardinality. */
export const KINDS = ['snapshot', 'poll', 'resync', 'write', 'other'] as const;
export type Kind = (typeof KINDS)[number];

/** Optional request header with which a client declares that a GET /tickets?since= is a resync. */
export const KIND_HEADER = 'x-pve-kind';

export interface HttpKindInput {
  method: string;
  /** Route pattern (`/tickets`, `/tickets/:id`), not the real path. */
  route: string | undefined;
  hasSince: boolean;
  /** Raw value of the x-pve-kind header, if any. */
  header: string | string[] | undefined;
}

/**
 * Derives `kind` for http_requests_total. Only `resync` is honoured from the header, and only on
 * GET /tickets with `since`; any other value is ignored and the derived rule applies.
 */
export function deriveHttpKind(input: HttpKindInput): Kind {
  const { method, route } = input;
  if (route === '/tickets' || route === '/tickets/:id') {
    if (method === 'POST' || method === 'PATCH') return 'write';
  }
  if (route === '/tickets' && method === 'GET') {
    if (!input.hasSince) return 'snapshot';
    return input.header === 'resync' ? 'resync' : 'poll';
  }
  return 'other';
}

/** Named repository queries (docs/03, 7.1) mapped to `kind`; `resync` is indistinguishable in the database. */
const DB_KIND = {
  'tickets.snapshot': 'snapshot',
  'tickets.list_since': 'poll',
  'tickets.insert': 'write',
  'tickets.update': 'write',
  'tickets.update_probe': 'write',
} as const satisfies Record<string, Kind>;

export function dbKindFor(queryName: string): Kind {
  return (DB_KIND as Record<string, Kind | undefined>)[queryName] ?? 'other';
}
