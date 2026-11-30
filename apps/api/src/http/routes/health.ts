/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        health.ts
 * @description Operational routes: /healthz (liveness), /readyz (Postgres and Redis) and /metrics (Prometheus).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { FastifyInstance } from 'fastify';
import type { Metrics } from '../../observability/metrics.js';
import { AppError } from '../errors.js';

export interface ReadinessChecks {
  postgres: boolean;
  redisPublisher: boolean;
  redisSubscriber: boolean;
}

export interface HealthRoutesDeps {
  metrics: Metrics;
  metricsEnabled: boolean;
  readiness: () => Promise<ReadinessChecks>;
}

const label = (up: boolean): 'up' | 'down' => (up ? 'up' : 'down');

export function registerHealthRoutes(app: FastifyInstance, deps: HealthRoutesDeps): void {
  app.get('/healthz', () => ({ status: 'ok' }));

  app.get('/readyz', async (_request, reply) => {
    const checks = await deps.readiness();
    const ok = checks.postgres && checks.redisPublisher && checks.redisSubscriber;
    return reply.code(ok ? 200 : 503).send({
      status: ok ? 'ok' : 'degraded',
      checks: {
        postgres: label(checks.postgres),
        redisPublisher: label(checks.redisPublisher),
        redisSubscriber: label(checks.redisSubscriber),
      },
    });
  });

  app.get('/metrics', async (_request, reply) => {
    if (!deps.metricsEnabled) throw new AppError('not_found', 'Metrics are disabled');
    const body = await deps.metrics.registry.metrics();
    return reply.type(deps.metrics.registry.contentType).send(body);
  });
}
