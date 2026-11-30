/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        db.test.ts
 * @description IT-012, ST-010 and query counting per operation (db_queries_total versus pg_stat_statements).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { buildSeedPlan, seedDatabase } from '../../src/db/seed.js';
import { resetTickets, stackInfo, startApp, withAdmin, type TestApp } from '../helpers/stack.js';

describe('migrations and trigger (IT-012)', () => {
  it('applies on a fresh database, is idempotent, and records schema_migrations', async () => {
    const dbName = `pve_mig_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    const url = stackInfo().adminUrl.replace(/\/pve$/, `/${dbName}`);
    try {
      const applied: string[] = [];
      expect(await runMigrations(url, { onApplied: (f) => applied.push(f) })).toEqual([
        '0001_init.sql',
      ]);
      expect(applied).toEqual(['0001_init.sql']);
      expect(await runMigrations(url)).toEqual([]); // second run: nothing pending
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      try {
        const rows = (await client.query('SELECT filename FROM schema_migrations')).rows;
        expect(rows).toEqual([{ filename: '0001_init.sql' }]);
        const idx = await client.query(
          "SELECT 1 FROM pg_indexes WHERE indexname = 'tickets_change_seq_key'",
        );
        expect(idx.rowCount).toBe(1);
      } finally {
        await client.end();
      }
    } finally {
      await withAdmin((c) => c.query(`DROP DATABASE ${dbName} WITH (FORCE)`));
    }
  });

  it('concurrent starters do not apply the migration twice', async () => {
    const dbName = `pve_mig_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    await withAdmin((c) => c.query(`CREATE DATABASE ${dbName}`));
    const url = stackInfo().adminUrl.replace(/\/pve$/, `/${dbName}`);
    try {
      const results = await Promise.all([
        runMigrations(url),
        runMigrations(url),
        runMigrations(url),
      ]);
      expect(results.flat()).toEqual(['0001_init.sql']);
    } finally {
      await withAdmin((c) => c.query(`DROP DATABASE ${dbName} WITH (FORCE)`));
    }
  });

  it('the trigger guarantees version, change_seq and updated_at even for a direct UPDATE', async () => {
    await resetTickets();
    await withAdmin(async (c) => {
      const ins = await c.query("INSERT INTO tickets (title) VALUES ('t') RETURNING *");
      const before = ins.rows[0];
      expect(before.version).toBe(1);
      const upd = await c.query("UPDATE tickets SET title = 'u' WHERE id = $1 RETURNING *", [
        before.id,
      ]);
      const after = upd.rows[0];
      expect(after.version).toBe(2);
      expect(Number(after.change_seq)).toBeGreaterThan(Number(before.change_seq));
      expect(after.updated_at.getTime()).toBeGreaterThanOrEqual(before.updated_at.getTime());
    });
  });

  it('CHECK constraints reject out-of-range data at the database', async () => {
    await withAdmin(async (c) => {
      await expect(
        c.query("INSERT INTO tickets (title, status) VALUES ('t','done')"),
      ).rejects.toMatchObject({
        code: '23514',
      });
      await expect(c.query("INSERT INTO tickets (title) VALUES ('')")).rejects.toMatchObject({
        code: '23514',
      });
    });
  });
});

describe('pve_app privileges (ST-010, T-14)', () => {
  async function asApp<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: stackInfo().appUrl });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  }

  it('can SELECT, INSERT and UPDATE tickets', async () => {
    await resetTickets();
    await asApp(async (c) => {
      const ins = await c.query("INSERT INTO tickets (title) VALUES ('ok') RETURNING id");
      await c.query("UPDATE tickets SET priority = 'high' WHERE id = $1", [ins.rows[0].id]);
      expect((await c.query('SELECT count(*)::int AS n FROM tickets')).rows[0].n).toBe(1);
    });
  });

  it('is denied DELETE, TRUNCATE, DROP TABLE, CREATE TABLE and ALTER', async () => {
    await asApp(async (c) => {
      for (const sql of [
        'DELETE FROM tickets',
        'TRUNCATE tickets',
        'DROP TABLE tickets',
        'CREATE TABLE evil (id int)',
        'ALTER TABLE tickets ADD COLUMN x int',
        'DROP SEQUENCE tickets_change_seq',
        'CREATE ROLE evil',
      ]) {
        await expect(c.query(sql), sql).rejects.toMatchObject({ code: '42501' });
      }
    });
  });

  it('cannot read the migration control table', async () => {
    await asApp(async (c) => {
      await expect(c.query('SELECT * FROM schema_migrations')).rejects.toMatchObject({
        code: '42501',
      });
    });
  });
});

describe('queries per operation (db_queries_total versus pg_stat_statements)', () => {
  let app: TestApp;
  beforeEach(async () => {
    await resetTickets();
    app = await startApp();
  });
  afterEach(() => app.stop());

  async function appCalls(): Promise<number> {
    return withAdmin(async (c) => {
      const r = await c.query(
        `SELECT coalesce(sum(s.calls), 0)::int AS calls
           FROM pg_stat_statements s JOIN pg_roles r ON r.oid = s.userid
          WHERE r.rolname = 'pve_app'`,
      );
      return r.rows[0].calls as number;
    });
  }

  async function counted(
    fn: () => Promise<void>,
  ): Promise<{ read: number; write: number; db: number }> {
    const r0 = await app.metric('db_queries_total', { op: 'read' });
    const w0 = await app.metric('db_queries_total', { op: 'write' });
    const c0 = await appCalls();
    await fn();
    const c1 = await appCalls();
    return {
      read: (await app.metric('db_queries_total', { op: 'read' })) - r0,
      write: (await app.metric('db_queries_total', { op: 'write' })) - w0,
      db: c1 - c0,
    };
  }

  it('matches the catalog of docs/03 section 7.1 operation by operation', async () => {
    // let the boot queries (cursor.current) settle before measuring
    const created = await counted(async () => {
      expect((await app.post('/tickets', { title: 'a' })).status).toBe(201);
    });
    expect(created).toEqual({ read: 0, write: 1, db: 1 });

    const list = (await (await app.get('/tickets')).json()) as { items: Array<{ id: string }> };
    const id = list.items[0]?.id ?? '';

    expect(
      await counted(async () => {
        await app.get(`/tickets/${id}`);
      }),
    ).toEqual({ read: 1, write: 0, db: 1 });

    expect(
      await counted(async () => {
        await app.get('/tickets');
      }),
    ).toEqual({ read: 1, write: 0, db: 1 });

    expect(
      await counted(async () => {
        await app.get('/tickets?since=0');
      }),
    ).toEqual({ read: 1, write: 0, db: 1 });

    expect(
      await counted(async () => {
        await app.get('/tickets?since=999');
      }),
    ).toEqual({ read: 1, write: 0, db: 1 }); // an idle poll still costs exactly one query

    expect(
      await counted(async () => {
        expect((await app.patch(`/tickets/${id}`, { priority: 'high' })).status).toBe(200);
      }),
    ).toEqual({ read: 0, write: 1, db: 1 });

    expect(
      await counted(async () => {
        expect((await app.patch(`/tickets/${id}`, { status: 'in_progress' })).status).toBe(200);
      }),
    ).toEqual({ read: 1, write: 1, db: 2 });

    expect(
      await counted(async () => {
        expect(
          (await app.patch(`/tickets/${id}`, { status: 'open', expectedVersion: 99 })).status,
        ).toBe(409);
      }),
    ).toEqual({ read: 1, write: 0, db: 1 }); // rejected after the probe, no UPDATE sent

    expect(
      await counted(async () => {
        await app.get('/tickets?since=abc'); // validation fails before any I/O
        await app.get('/tickets/not-a-uuid');
        await app.post('/tickets', { title: '' });
      }),
    ).toEqual({ read: 0, write: 0, db: 0 });
  });

  it('connections never exceed DB_POOL_MAX', async () => {
    await app.stop();
    app = await startApp({ dbPoolMax: 3 });
    await Promise.all(Array.from({ length: 30 }, () => app.post('/tickets', { title: 'p' })));
    expect(await app.metric('db_pool_connections', { state: 'total' })).toBeLessThanOrEqual(3);
    const used = await withAdmin(async (c) => {
      const r = await c.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'pve_app'",
      );
      return r.rows[0].n as number;
    });
    expect(used).toBeLessThanOrEqual(3);
  });
});

describe('seed (make seed)', () => {
  it('inserts the 200 deterministic tickets as pve_app, and a second run changes nothing', async () => {
    await resetTickets();
    const client = new pg.Client({ connectionString: stackInfo().appUrl });
    await client.connect();
    try {
      expect(await seedDatabase(client, buildSeedPlan())).toBe(200);
      expect(await seedDatabase(client, buildSeedPlan())).toBe(0);
      const r = await client.query(
        'SELECT count(*)::int AS n, count(DISTINCT change_seq)::int AS seqs, max(version)::int AS maxv FROM tickets',
      );
      expect(r.rows[0].n).toBe(200);
      expect(r.rows[0].seqs).toBe(200); // every ticket carries its own, unique change_seq
      expect(r.rows[0].maxv).toBeGreaterThanOrEqual(2); // the walked status paths bumped versions
    } finally {
      await client.end();
    }
  });
});
