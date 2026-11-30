/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        pgStats.ts
 * @description pg_stat_statements counters filtered by the pve_app role (reset and delta) and pg_stat_activity connection counts.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import pg from 'pg';
import { sleep } from '../http.js';

export const APP_ROLE = 'pve_app';

export interface PgCounters {
  reads: number;
  writes: number;
}

export interface PgDelta extends PgCounters {
  total: number;
}

/**
 * Sum of `calls` for statements of the application role in the current database.
 * Reads are statements starting with SELECT (case-insensitive); everything else counts as write (docs/03 9.2).
 */
export const COUNTERS_SQL = `
  SELECT
    COALESCE(SUM(calls) FILTER (WHERE query ~* '^\\s*select'), 0)::text     AS reads,
    COALESCE(SUM(calls) FILTER (WHERE NOT (query ~* '^\\s*select')), 0)::text AS writes
  FROM pg_stat_statements
  WHERE userid = (SELECT oid FROM pg_roles WHERE rolname = $1)
    AND dbid   = (SELECT oid FROM pg_database WHERE datname = current_database())`;

export const ACTIVITY_SQL = `
  SELECT count(*)::int AS n FROM pg_stat_activity
  WHERE datname = current_database() AND usename = $1`;

export function deltaCounters(from: PgCounters, to: PgCounters): PgDelta {
  const reads = Math.max(0, to.reads - from.reads);
  const writes = Math.max(0, to.writes - from.writes);
  return { reads, writes, total: reads + writes };
}

/** Connection to the database as the administrative role (reset, pg_stat_statements, seeding). */
export class PgAdmin {
  private readonly client: pg.Client;
  private connected = false;

  constructor(connectionString: string) {
    this.client = new pg.Client({ connectionString });
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    await this.client.connect();
    this.connected = true;
  }

  async close(): Promise<void> {
    if (!this.connected) return;
    this.connected = false;
    await this.client.end();
  }

  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    return this.client.query<T>(text, values);
  }

  /** Throws a descriptive error when the extension or the role is not usable. */
  async assertPgStatStatements(): Promise<void> {
    try {
      await this.client.query('SELECT 1 FROM pg_stat_statements LIMIT 1');
    } catch (err) {
      throw new Error(
        `pg_stat_statements indisponível (${err instanceof Error ? err.message : String(err)}). ` +
          'Confirme shared_preload_libraries=pg_stat_statements e CREATE EXTENSION no banco.',
      );
    }
    const role = await this.client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
    if (role.rowCount === 0) throw new Error(`o papel ${APP_ROLE} não existe no Postgres`);
  }

  async resetStatements(): Promise<void> {
    await this.client.query('SELECT pg_stat_statements_reset()');
  }

  async counters(): Promise<PgCounters> {
    const r = await this.client.query<{ reads: string; writes: string }>(COUNTERS_SQL, [APP_ROLE]);
    const row = r.rows[0];
    return { reads: Number(row?.reads ?? 0), writes: Number(row?.writes ?? 0) };
  }

  async appConnections(): Promise<number> {
    const r = await this.client.query<{ n: number }>(ACTIVITY_SQL, [APP_ROLE]);
    return Number(r.rows[0]?.n ?? 0);
  }
}

/** Samples the number of application connections at 1 Hz while running. */
export class ConnectionSampler {
  private readonly values: Array<{ atMs: number; n: number }> = [];
  private running = false;
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly source: { appConnections(): Promise<number> },
    private readonly intervalMs = 1000,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
  }

  /** Mean and max of the samples inside [startMs, endMs]; zeros when there is none. */
  summarize(startMs: number, endMs: number): { mean: number; max: number; samples: number } {
    const inside = this.values.filter((v) => v.atMs >= startMs && v.atMs <= endMs);
    if (inside.length === 0) return { mean: 0, max: 0, samples: 0 };
    const sum = inside.reduce((a, v) => a + v.n, 0);
    return {
      mean: sum / inside.length,
      max: Math.max(...inside.map((v) => v.n)),
      samples: inside.length,
    };
  }

  private async run(): Promise<void> {
    while (this.running) {
      const t0 = Date.now();
      try {
        this.values.push({ atMs: Date.now(), n: await this.source.appConnections() });
      } catch {
        // a missed sample is not fatal; the run keeps the samples it has
      }
      const wait = this.intervalMs - (Date.now() - t0);
      if (wait > 0 && this.running) await sleep(wait);
    }
  }
}
