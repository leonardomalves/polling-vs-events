/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        runtime.ts
 * @description Composition root: wires pool, Redis clients, buffer, gateway, subscriber and the Fastify app; start and stop.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { pino, type Logger } from 'pino';
import type pg from 'pg';
import { buildApp } from './app.js';
import { describeConfig, type Config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { TicketsRepo } from './db/ticketsRepo.js';
import { ReplayBuffer } from './domain/replayBuffer.js';
import { SseGateway } from './events/gateway.js';
import { createPublisherClient, RedisPublisher } from './events/publisher.js';
import { createSubscriberClient, EventSubscriber } from './events/subscriber.js';
import { createMetrics, type Metrics } from './observability/metrics.js';

export interface Runtime {
  app: FastifyInstance;
  log: Logger;
  config: Config;
  pool: pg.Pool;
  repo: TicketsRepo;
  buffer: ReplayBuffer;
  gateway: SseGateway;
  subscriber: EventSubscriber;
  metrics: Metrics;
  publisherClient: Redis;
  subscriberClient: Redis;
  /** Applies migrations (if enabled), starts the subscription and begins listening. */
  start(): Promise<{ address: string; port: number }>;
  /** Graceful stop: drain SSE, close HTTP, Redis and the pool. Safe to call more than once. */
  stop(): Promise<void>;
}

export function createLogger(level: Config['logLevel']): Logger {
  return pino({
    level,
    base: null, // no pid or hostname: the log must not identify the host
    redact: {
      paths: ['req.headers', 'databaseUrl', 'redisUrl', 'migrateDatabaseUrl'],
      censor: '[redacted]',
    },
  });
}

export async function createRuntime(config: Config, logger?: Logger): Promise<Runtime> {
  const log = logger ?? createLogger(config.logLevel);
  const metrics = createMetrics({
    sseMaxConnections: config.sseMaxConnections,
    sseReplayMaxEvents: config.sseReplayMaxEvents,
  });

  // The runtime pool only ever sees DATABASE_URL (T-14); the admin URL is used by start() once and dropped.
  const { migrateDatabaseUrl } = config;
  const runtimeConfig: Config = { ...config, migrateDatabaseUrl: undefined };

  const pool = createPool(runtimeConfig.databaseUrl, {
    max: runtimeConfig.dbPoolMax,
    statementTimeoutMs: runtimeConfig.dbStatementTimeoutMs,
    onError: (err) => log.error({ err }, 'pg_pool_error'),
  });
  const repo = new TicketsRepo(pool, metrics);

  const publisherClient = createPublisherClient(runtimeConfig.redisUrl, (err) =>
    log.warn({ err: err.message }, 'redis_publisher_error'),
  );
  const subscriberClient = createSubscriberClient(runtimeConfig.redisUrl, (err) =>
    log.warn({ err: err.message }, 'redis_subscriber_error'),
  );

  const buffer = new ReplayBuffer(
    {
      windowMs: runtimeConfig.sseReplayWindowSeconds * 1000,
      maxEvents: runtimeConfig.sseReplayMaxEvents,
      overlap: runtimeConfig.sseReplayOverlap,
    },
    Date.now,
    0, // raised to the database cursor by subscriber.start(), after the subscription exists
  );
  const gateway = new SseGateway(
    {
      retryMs: runtimeConfig.sseRetryMs,
      heartbeatSeconds: runtimeConfig.sseHeartbeatSeconds,
      maxConnections: runtimeConfig.sseMaxConnections,
      maxBufferedBytes: runtimeConfig.sseMaxBufferedBytes,
    },
    buffer,
    metrics,
    log,
  );
  const subscriber = new EventSubscriber({
    client: subscriberClient,
    channel: runtimeConfig.eventsChannel,
    buffer,
    sink: gateway,
    currentCursor: () => repo.currentCursor(),
    metrics,
    log,
  });

  metrics.runtime.pool = pool;
  metrics.runtime.buffer = buffer;
  metrics.runtime.gateway = gateway;
  metrics.runtime.subscriberConnected = () => subscriber.isConnected;

  const withTimeout = async (p: Promise<unknown>, ms: number): Promise<boolean> => {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), ms);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const app = await buildApp({
    config: runtimeConfig,
    logger: log,
    repo,
    publisher: new RedisPublisher(publisherClient, runtimeConfig.eventsChannel),
    gateway,
    metrics,
    readiness: async () => ({
      postgres: await withTimeout(repo.ping(), 2000),
      redisPublisher: publisherClient.status === 'ready',
      redisSubscriber: subscriber.isConnected,
    }),
  });

  let stopped = false;
  const runtime: Runtime = {
    app,
    log,
    config: runtimeConfig,
    pool,
    repo,
    buffer,
    gateway,
    subscriber,
    metrics,
    publisherClient,
    subscriberClient,
    async start() {
      if (runtimeConfig.migrateOnStart) {
        const url = migrateDatabaseUrl ?? runtimeConfig.databaseUrl;
        await runMigrations(url, {
          onApplied: (filename) => log.info({ filename }, 'migration_applied'),
        });
      }
      await new Promise<void>((resolve, reject) => {
        if (publisherClient.status === 'ready') return resolve();
        const timer = setTimeout(
          () => reject(new Error('redis publisher not ready after 30s')),
          30000,
        );
        publisherClient.once('ready', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      await subscriber.start();
      gateway.startHeartbeat();
      const address = await app.listen({ host: runtimeConfig.host, port: runtimeConfig.port });
      const info = app.server.address();
      const port = typeof info === 'object' && info !== null ? info.port : runtimeConfig.port;
      log.info({ port, config: describeConfig(runtimeConfig) }, 'server_started');
      return { address, port };
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      log.info({ connections: gateway.size }, 'shutdown_begin');
      await gateway.shutdown(runtimeConfig.shutdownGraceSeconds * 1000);
      await subscriber.stop();
      await app.close();
      publisherClient.disconnect();
      await pool.end().catch(() => undefined);
      log.info('shutdown_done');
    },
  };
  return runtime;
}
