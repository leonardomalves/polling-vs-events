/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        stack.ts
 * @description Integration test harness: fresh runtime per test against the shared containers, db reset, metrics and http helpers.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import pg from 'pg';
import { inject } from 'vitest';
import { loadConfig, type Config } from '../../src/config.js';
import { createLogger, createRuntime, type Runtime } from '../../src/runtime.js';

export interface TestApp {
  rt: Runtime;
  baseUrl: string;
  config: Config;
  channel: string;
  stop(): Promise<void>;
  get(path: string, init?: RequestInit): Promise<Response>;
  post(path: string, body: unknown, init?: RequestInit): Promise<Response>;
  patch(path: string, body: unknown, init?: RequestInit): Promise<Response>;
  /** Value from /metrics: the sum of every series matching the given labels (0 when absent). */
  metric(name: string, labels?: Record<string, string>): Promise<number>;
}

export function stackInfo() {
  return inject('pveStack');
}

export async function withAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: stackInfo().adminUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function resetTickets(): Promise<void> {
  await withAdmin((c) => c.query('TRUNCATE tickets RESTART IDENTITY'));
}

export async function startApp(overrides: Partial<Config> = {}): Promise<TestApp> {
  const info = stackInfo();
  const channel = `tickets.changed.${randomUUID()}`;
  const config: Config = {
    ...loadConfig({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000', // replaced by an ephemeral port below (the validated range excludes 0)
      LOG_LEVEL: 'silent',
      DATABASE_URL: info.appUrl,
      REDIS_URL: info.redisUrl,
      EVENTS_CHANNEL: channel,
      MIGRATE_ON_START: 'false',
      SHUTDOWN_GRACE_SECONDS: '0',
      SSE_RETRY_MS: '250',
    }),
    port: 0,
    ...overrides,
  };
  const rt = await createRuntime(config, createLogger('silent'));
  const { port } = await rt.start();
  const baseUrl = `http://127.0.0.1:${port}`;

  const json = (method: string, path: string, body: unknown, init: RequestInit = {}) =>
    fetch(baseUrl + path, {
      method,
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
      body: JSON.stringify(body),
    });

  return {
    rt,
    baseUrl,
    config,
    channel,
    stop: () => rt.stop(),
    get: (path, init) => fetch(baseUrl + path, init),
    post: (path, body, init) => json('POST', path, body, init),
    patch: (path, body, init) => json('PATCH', path, body, init),
    async metric(name, labels = {}) {
      const text = await (await fetch(`${baseUrl}/metrics`)).text();
      return readMetric(text, name, labels);
    },
  };
}

export function readMetric(
  text: string,
  name: string,
  labels: Record<string, string> = {},
): number {
  let total = 0;
  let seen = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || !line.startsWith(name)) continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{([^}]*)\})?\s+(\S+)$/);
    if (!m || m[1] !== name) continue;
    const found: Record<string, string> = {};
    for (const part of (m[3] ?? '').split(',')) {
      const kv = part.match(/^(\w+)="(.*)"$/);
      if (kv?.[1] !== undefined) found[kv[1]] = kv[2] ?? '';
    }
    if (Object.entries(labels).every(([k, v]) => found[k] === v)) {
      total += Number(m[4]); // series that differ only in unspecified labels (e.g. kind) are summed
      seen = true;
    }
  }
  return seen ? total : 0;
}

/** Redis client for the test itself (publishing raw messages, CLIENT KILL, subscribing). */
export function testRedis(): Redis {
  return new Redis(stackInfo().redisUrl, { maxRetriesPerRequest: 2 });
}

export async function waitUntil(
  cond: () => boolean | Promise<boolean>,
  timeoutMs = 5000,
  intervalMs = 25,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > deadline) throw new Error(`waitUntil timed out after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
