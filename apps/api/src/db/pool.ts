/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        pool.ts
 * @description Postgres connection pool factory (runtime pool uses DATABASE_URL only, with statement_timeout).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import pg from 'pg';

export interface PoolOptions {
  max: number;
  statementTimeoutMs: number;
  onError?: (err: Error) => void;
}

export function createPool(connectionString: string, opts: PoolOptions): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: opts.max,
    statement_timeout: opts.statementTimeoutMs,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    application_name: 'pve-api',
  });
  // an idle client error must never crash the process: the pool discards the client
  pool.on('error', (err) => opts.onError?.(err));
  return pool;
}
