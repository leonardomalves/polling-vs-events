/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        migrate.ts
 * @description SQL migration runner with a schema_migrations control table; idempotent and lock-protected.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** apps/api/migrations, from both src/db (dev) and dist/db (build); /app/migrations in the image. */
export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations', import.meta.url));

const LOCK_KEY = 7_302_026; // arbitrary constant: serializes concurrent starters

export interface MigrateOptions {
  dir?: string;
  onApplied?: (filename: string) => void;
}

/** Applies pending *.sql files in lexical order, each in its own transaction. Returns applied names. */
export async function runMigrations(
  connectionString: string,
  opts: MigrateOptions = {},
): Promise<string[]> {
  const dir = opts.dir ?? DEFAULT_MIGRATIONS_DIR;
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const client = new pg.Client({ connectionString, application_name: 'pve-migrate' });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   text        PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const done = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations');
    const seen = new Set(done.rows.map((r) => r.filename));
    for (const file of files) {
      if (seen.has(file)) continue;
      const sql = await readFile(join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
      applied.push(file);
      opts.onApplied?.(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
  return applied;
}
