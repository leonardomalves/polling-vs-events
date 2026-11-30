/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.ts
 * @description Reads and validates the API environment variables (docs/03, table 8.1); fails with an objective message.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: LogLevel;
  databaseUrl: string;
  redisUrl: string;
  dbPoolMax: number;
  dbStatementTimeoutMs: number;
  migrateOnStart: boolean;
  /** Admin role URL, used only during the startup migration and discarded afterwards (T-14). */
  migrateDatabaseUrl: string | undefined;
  bodyLimitBytes: number;
  corsOrigins: string[];
  ticketsPageDefault: number;
  ticketsPageMax: number;
  eventsChannel: string;
  publishTimeoutMs: number;
  sseRetryMs: number;
  sseHeartbeatSeconds: number;
  sseReplayWindowSeconds: number;
  sseReplayMaxEvents: number;
  sseReplayOverlap: number;
  sseMaxConnections: number;
  sseMaxBufferedBytes: number;
  shutdownGraceSeconds: number;
  metricsEnabled: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

/** Empty strings count as unset (compose may pass `${VAR:-}`). */
function raw(env: Env, name: string): string | undefined {
  const v = env[name];
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}

class Reader {
  readonly problems: string[] = [];
  constructor(private readonly env: Env) {}

  int(name: string, def: number, min: number, max: number): number {
    const v = raw(this.env, name);
    if (v === undefined) return def;
    if (!/^-?\d+$/.test(v) || Number(v) < min || Number(v) > max) {
      this.problems.push(`${name}: expected an integer in ${min}..${max}, got "${v}"`);
      return def;
    }
    return Number(v);
  }

  bool(name: string, def: boolean): boolean {
    const v = raw(this.env, name);
    if (v === undefined) return def;
    if (v === 'true') return true;
    if (v === 'false') return false;
    this.problems.push(`${name}: expected "true" or "false", got "${v}"`);
    return def;
  }

  oneOf<T extends string>(name: string, def: T, allowed: readonly T[]): T {
    const v = raw(this.env, name);
    if (v === undefined) return def;
    if (!(allowed as readonly string[]).includes(v)) {
      this.problems.push(`${name}: expected one of ${allowed.join(', ')}, got "${v}"`);
      return def;
    }
    return v as T;
  }

  text(name: string, def: string): string {
    return raw(this.env, name) ?? def;
  }

  /** Never echoes the value: URLs may carry credentials. */
  url(name: string, def: string | undefined, protocols: string[]): string | undefined {
    const v = raw(this.env, name);
    if (v === undefined) return def;
    try {
      const u = new URL(v);
      if (!protocols.includes(u.protocol)) throw new Error('protocol');
    } catch {
      this.problems.push(`${name}: expected a URL with scheme ${protocols.join(' or ')}`);
      return def;
    }
    return v;
  }

  origins(name: string, def: string[]): string[] {
    const v = raw(this.env, name);
    if (v === undefined) return def;
    const list = v
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '');
    for (const o of list) {
      let ok = false;
      try {
        const u = new URL(o);
        ok = (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === o;
      } catch {
        ok = false;
      }
      if (!ok) {
        this.problems.push(`${name}: "${o}" is not an origin such as http://localhost:8090`);
      }
    }
    return list;
  }
}

export function loadConfig(env: Env = process.env): Config {
  const r = new Reader(env);
  const pageMax = r.int('TICKETS_PAGE_MAX', 500, 1, 1000);
  const pageDefault = r.int('TICKETS_PAGE_DEFAULT', 100, 1, pageMax);

  const config: Config = {
    nodeEnv: r.oneOf('NODE_ENV', 'production', ['development', 'test', 'production'] as const),
    host: r.text('HOST', '0.0.0.0'),
    port: r.int('PORT', 3000, 1, 65535),
    logLevel: r.oneOf('LOG_LEVEL', 'info', LOG_LEVELS),
    databaseUrl:
      r.url('DATABASE_URL', 'postgres://pve_app:pve_app_dev@postgres:5432/pve', [
        'postgres:',
        'postgresql:',
      ]) ?? '',
    redisUrl: r.url('REDIS_URL', 'redis://redis:6379', ['redis:', 'rediss:']) ?? '',
    dbPoolMax: r.int('DB_POOL_MAX', 20, 1, 200),
    dbStatementTimeoutMs: r.int('DB_STATEMENT_TIMEOUT_MS', 5000, 100, 60000),
    migrateOnStart: r.bool('MIGRATE_ON_START', true),
    migrateDatabaseUrl: r.url('MIGRATE_DATABASE_URL', undefined, ['postgres:', 'postgresql:']),
    bodyLimitBytes: r.int('BODY_LIMIT_BYTES', 16384, 1024, 1048576),
    corsOrigins: r.origins('CORS_ORIGINS', ['http://localhost:8090', 'http://localhost:5173']),
    ticketsPageDefault: pageDefault,
    ticketsPageMax: pageMax,
    eventsChannel: r.text('EVENTS_CHANNEL', 'tickets.changed'),
    publishTimeoutMs: r.int('PUBLISH_TIMEOUT_MS', 200, 10, 5000),
    sseRetryMs: r.int('SSE_RETRY_MS', 2000, 250, 60000),
    sseHeartbeatSeconds: r.int('SSE_HEARTBEAT_SECONDS', 15, 1, 120),
    sseReplayWindowSeconds: r.int('SSE_REPLAY_WINDOW_SECONDS', 120, 10, 3600),
    sseReplayMaxEvents: r.int('SSE_REPLAY_MAX_EVENTS', 10000, 100, 1000000),
    sseReplayOverlap: r.int('SSE_REPLAY_OVERLAP', 50, 0, 1000),
    sseMaxConnections: r.int('SSE_MAX_CONNECTIONS', 10000, 1, 100000),
    sseMaxBufferedBytes: r.int('SSE_MAX_BUFFERED_BYTES', 1048576, 16384, 67108864),
    shutdownGraceSeconds: r.int('SHUTDOWN_GRACE_SECONDS', 10, 0, 120),
    metricsEnabled: r.bool('METRICS_ENABLED', true),
  };

  if (config.ticketsPageDefault > config.ticketsPageMax) {
    r.problems.push('TICKETS_PAGE_DEFAULT: must not exceed TICKETS_PAGE_MAX');
  }
  if (r.problems.length > 0) throw new ConfigError(r.problems);
  return config;
}

/** Non-sensitive view of the configuration for the startup log (no URLs, no credentials). */
export function describeConfig(c: Config): Record<string, string | number | boolean> {
  return {
    nodeEnv: c.nodeEnv,
    host: c.host,
    port: c.port,
    dbPoolMax: c.dbPoolMax,
    dbStatementTimeoutMs: c.dbStatementTimeoutMs,
    migrateOnStart: c.migrateOnStart,
    bodyLimitBytes: c.bodyLimitBytes,
    corsOrigins: c.corsOrigins.join(','),
    eventsChannel: c.eventsChannel,
    publishTimeoutMs: c.publishTimeoutMs,
    sseRetryMs: c.sseRetryMs,
    sseHeartbeatSeconds: c.sseHeartbeatSeconds,
    sseReplayWindowSeconds: c.sseReplayWindowSeconds,
    sseReplayMaxEvents: c.sseReplayMaxEvents,
    sseReplayOverlap: c.sseReplayOverlap,
    sseMaxConnections: c.sseMaxConnections,
    sseMaxBufferedBytes: c.sseMaxBufferedBytes,
    shutdownGraceSeconds: c.shutdownGraceSeconds,
    metricsEnabled: c.metricsEnabled,
  };
}
