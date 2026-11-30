/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticketsRepo.ts
 * @description Named single-statement queries for tickets (docs/03, 7.1); each call is counted in db_queries_total.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type pg from 'pg';
import { dbKindFor } from '../observability/kind.js';
import type { Metrics } from '../observability/metrics.js';
import type { Priority, Status, Ticket } from '../domain/ticket.js';

type Op = 'read' | 'write';

interface TicketRow {
  id: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  version: number;
  change_seq: string;
  created_at: Date;
  updated_at: Date;
}

export function mapTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    version: row.version,
    changeSeq: Number(row.change_seq),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface InsertTicket {
  title: string;
  description: string;
  status: Status;
  priority: Priority;
}

export interface UpdateTicket {
  title?: string;
  description?: string;
  status?: Status;
  priority?: Priority;
  /** Optimistic-lock version; the UPDATE only affects the row when it still matches. */
  expectedVersion?: number;
}

export interface ProbeResult {
  status: Status;
  version: number;
}

/** SQL text of every named query, kept in one place so that tests can assert the catalog. */
export const SQL = {
  'tickets.insert':
    'INSERT INTO tickets (title, description, status, priority) VALUES ($1,$2,$3,$4) RETURNING *',
  'tickets.update':
    'UPDATE tickets SET title = COALESCE($2, title), description = COALESCE($3, description), ' +
    'status = COALESCE($4, status), priority = COALESCE($5, priority) ' +
    'WHERE id = $1 AND ($6::int IS NULL OR version = $6) RETURNING *',
  'tickets.update_probe': 'SELECT status, version FROM tickets WHERE id = $1',
  'tickets.get_by_id': 'SELECT * FROM tickets WHERE id = $1',
  'tickets.list_since':
    'SELECT * FROM tickets WHERE change_seq > $1 ORDER BY change_seq ASC LIMIT $2',
  'tickets.snapshot': 'SELECT * FROM tickets ORDER BY change_seq DESC LIMIT $1',
  'cursor.current': 'SELECT COALESCE(MAX(change_seq), 0) AS cursor FROM tickets',
  'health.ping': 'SELECT 1 AS ok',
} as const;

export class TicketsRepo {
  constructor(
    private readonly pool: Pick<pg.Pool, 'query'>,
    private readonly metrics: Metrics,
  ) {}

  private async run<R extends pg.QueryResultRow>(
    op: Op,
    name: keyof typeof SQL,
    values: unknown[] = [],
  ): Promise<R[]> {
    this.metrics.dbQueries.inc({ op, kind: dbKindFor(name) });
    const end = this.metrics.dbQueryDuration.startTimer({ op });
    try {
      const res = await this.pool.query<R>(SQL[name], values);
      return res.rows;
    } finally {
      end();
    }
  }

  async insert(t: InsertTicket): Promise<Ticket> {
    const rows = await this.run<TicketRow>('write', 'tickets.insert', [
      t.title,
      t.description,
      t.status,
      t.priority,
    ]);
    return mapTicket(requireRow(rows));
  }

  /** Returns null when no row matches id (and expectedVersion, if given). */
  async update(id: string, patch: UpdateTicket): Promise<Ticket | null> {
    const rows = await this.run<TicketRow>('write', 'tickets.update', [
      id,
      patch.title ?? null,
      patch.description ?? null,
      patch.status ?? null,
      patch.priority ?? null,
      patch.expectedVersion ?? null,
    ]);
    return rows[0] ? mapTicket(rows[0]) : null;
  }

  async updateProbe(id: string): Promise<ProbeResult | null> {
    const rows = await this.run<ProbeResult>('read', 'tickets.update_probe', [id]);
    return rows[0] ?? null;
  }

  async getById(id: string): Promise<Ticket | null> {
    const rows = await this.run<TicketRow>('read', 'tickets.get_by_id', [id]);
    return rows[0] ? mapTicket(rows[0]) : null;
  }

  /** Returns up to `limit + 1` rows in ascending change_seq order (the extra row signals hasMore). */
  async listSince(since: number, limit: number): Promise<Ticket[]> {
    const rows = await this.run<TicketRow>('read', 'tickets.list_since', [since, limit + 1]);
    return rows.map(mapTicket);
  }

  /** Latest `limit` tickets, returned in ascending change_seq order. */
  async snapshot(limit: number): Promise<Ticket[]> {
    const rows = await this.run<TicketRow>('read', 'tickets.snapshot', [limit]);
    return rows.map(mapTicket).reverse();
  }

  async currentCursor(): Promise<number> {
    const rows = await this.run<{ cursor: string }>('read', 'cursor.current');
    return Number(requireRow(rows).cursor);
  }

  async ping(): Promise<void> {
    await this.run('read', 'health.ping');
  }
}

function requireRow<R>(rows: R[]): R {
  const row = rows[0];
  if (row === undefined) throw new Error('query returned no rows');
  return row;
}
