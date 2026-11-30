/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        globalSetup.ts
 * @description Vitest globalSetup: Postgres 16 and Redis 7 via Testcontainers (or the compose services), roles and migration.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../../src/db/migrate.js';

export interface StackInfo {
  adminUrl: string;
  appUrl: string;
  redisUrl: string;
  source: 'testcontainers' | 'compose';
}

declare module 'vitest' {
  export interface ProvidedContext {
    pveStack: StackInfo;
  }
}

const INIT_SQL = fileURLToPath(
  new URL('../../../../infra/postgres/init/01-init.sql', import.meta.url),
);

async function waitForPostgres(url: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      return;
    } catch (err) {
      await client.end().catch(() => undefined);
      if (Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const containers: StartedTestContainer[] = [];
  let info: StackInfo;

  if (process.env.PVE_TEST_SERVICES === 'compose') {
    // Fallback: use the compose services on localhost (roles and extension already created by the init script).
    info = {
      adminUrl: 'postgres://pve_admin:pve_admin_dev@localhost:5432/pve',
      appUrl: 'postgres://pve_app:pve_app_dev@localhost:5432/pve',
      redisUrl: 'redis://localhost:6379',
      source: 'compose',
    };
    await waitForPostgres(info.adminUrl);
  } else {
    const postgres = await new GenericContainer('postgres:16-alpine')
      .withEnvironment({
        POSTGRES_DB: 'pve',
        POSTGRES_USER: 'pve_admin',
        POSTGRES_PASSWORD: 'pve_admin_dev',
      })
      .withCommand([
        'postgres',
        '-c',
        'shared_preload_libraries=pg_stat_statements',
        '-c',
        'pg_stat_statements.track=top',
        '-c',
        'max_connections=200',
        '-c',
        'fsync=off',
      ])
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
      .start();
    const redis = await new GenericContainer('redis:7-alpine')
      .withCommand(['redis-server', '--save', '', '--appendonly', 'no'])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start();
    containers.push(postgres, redis);

    const pgHost = `${postgres.getHost()}:${postgres.getMappedPort(5432)}`;
    info = {
      adminUrl: `postgres://pve_admin:pve_admin_dev@${pgHost}/pve`,
      appUrl: `postgres://pve_app:pve_app_dev@${pgHost}/pve`,
      redisUrl: `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`,
      source: 'testcontainers',
    };
    await waitForPostgres(info.adminUrl);

    // same roles and extension as the compose init script (infra/postgres/init/01-init.sql)
    const admin = new pg.Client({ connectionString: info.adminUrl });
    await admin.connect();
    try {
      await admin.query(await readFile(INIT_SQL, 'utf8'));
    } finally {
      await admin.end();
    }
  }

  await runMigrations(info.adminUrl);
  project.provide('pveStack', info);

  return async () => {
    await Promise.all(containers.map((c) => c.stop({ timeout: 5000 })));
  };
}
