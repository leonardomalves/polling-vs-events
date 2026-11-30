/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.test.ts
 * @description UT-020: configuration defaults, ranges and objective startup failures.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { ConfigError, describeConfig, loadConfig } from '../../src/config.js';

describe('loadConfig (UT-020)', () => {
  it('applies every default of docs/03 table 8.1', () => {
    const c = loadConfig({});
    expect(c).toMatchObject({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 3000,
      logLevel: 'info',
      databaseUrl: 'postgres://pve_app:pve_app_dev@postgres:5432/pve',
      redisUrl: 'redis://redis:6379',
      dbPoolMax: 20,
      dbStatementTimeoutMs: 5000,
      migrateOnStart: true,
      migrateDatabaseUrl: undefined,
      bodyLimitBytes: 16384,
      corsOrigins: ['http://localhost:8090', 'http://localhost:5173'],
      ticketsPageDefault: 100,
      ticketsPageMax: 500,
      eventsChannel: 'tickets.changed',
      publishTimeoutMs: 200,
      sseRetryMs: 2000,
      sseHeartbeatSeconds: 15,
      sseReplayWindowSeconds: 120,
      sseReplayMaxEvents: 10000,
      sseReplayOverlap: 50,
      sseMaxConnections: 10000,
      sseMaxBufferedBytes: 1048576,
      shutdownGraceSeconds: 10,
      metricsEnabled: true,
    });
  });

  it('treats empty values as unset', () => {
    const c = loadConfig({ MIGRATE_DATABASE_URL: '', PORT: '', CLIENTS: '' });
    expect(c.migrateDatabaseUrl).toBeUndefined();
    expect(c.port).toBe(3000);
  });

  it('reads overrides', () => {
    const c = loadConfig({
      PORT: '8081',
      MIGRATE_ON_START: 'false',
      MIGRATE_DATABASE_URL: 'postgres://pve_admin:x@db:5432/pve',
      CORS_ORIGINS: 'https://a.example, http://localhost:1',
      SSE_MAX_CONNECTIONS: '5',
      LOG_LEVEL: 'debug',
    });
    expect(c.port).toBe(8081);
    expect(c.migrateOnStart).toBe(false);
    expect(c.migrateDatabaseUrl).toContain('pve_admin');
    expect(c.corsOrigins).toEqual(['https://a.example', 'http://localhost:1']);
    expect(c.sseMaxConnections).toBe(5);
    expect(c.logLevel).toBe('debug');
  });

  it.each([
    ['PORT', '0'],
    ['PORT', '65536'],
    ['PORT', 'abc'],
    ['DB_POOL_MAX', '201'],
    ['DB_STATEMENT_TIMEOUT_MS', '99'],
    ['BODY_LIMIT_BYTES', '1023'],
    ['PUBLISH_TIMEOUT_MS', '9'],
    ['SSE_RETRY_MS', '249'],
    ['SSE_HEARTBEAT_SECONDS', '0'],
    ['SSE_REPLAY_WINDOW_SECONDS', '9'],
    ['SSE_REPLAY_MAX_EVENTS', '99'],
    ['SSE_REPLAY_OVERLAP', '1001'],
    ['SSE_MAX_CONNECTIONS', '0'],
    ['SSE_MAX_BUFFERED_BYTES', '16383'],
    ['SHUTDOWN_GRACE_SECONDS', '121'],
    ['TICKETS_PAGE_MAX', '1001'],
    ['MIGRATE_ON_START', 'yes'],
    ['METRICS_ENABLED', '1'],
    ['LOG_LEVEL', 'verbose'],
    ['NODE_ENV', 'staging'],
  ])('rejects %s=%s naming the variable', (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(ConfigError);
    try {
      loadConfig({ [name]: value });
    } catch (err) {
      expect((err as ConfigError).problems.join('\n')).toContain(name);
    }
  });

  it('rejects page default above page max', () => {
    expect(() => loadConfig({ TICKETS_PAGE_MAX: '50', TICKETS_PAGE_DEFAULT: '60' })).toThrow(
      /TICKETS_PAGE_DEFAULT/,
    );
  });

  it('rejects malformed URLs and origins without echoing credentials', () => {
    const secret = 'topsecretpassword';
    let message = '';
    try {
      loadConfig({
        DATABASE_URL: `mysql://user:${secret}@host/db`,
        REDIS_URL: 'not a url',
        CORS_ORIGINS: '*',
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).toMatch(/REDIS_URL/);
    expect(message).toMatch(/CORS_ORIGINS/);
    expect(message).not.toContain(secret);
  });

  it('reports all problems at once', () => {
    try {
      loadConfig({ PORT: '0', DB_POOL_MAX: '0' });
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as ConfigError).problems).toHaveLength(2);
    }
  });

  it('describeConfig leaves URLs and credentials out', () => {
    const c = loadConfig({
      DATABASE_URL: 'postgres://u:pw@h/db',
      MIGRATE_DATABASE_URL: 'postgres://a:pw2@h/db',
    });
    const text = JSON.stringify(describeConfig(c));
    expect(text).not.toContain('pw');
    expect(text).not.toContain('postgres://');
  });
});
