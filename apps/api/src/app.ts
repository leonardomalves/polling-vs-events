/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        app.ts
 * @description buildApp(deps): testable Fastify factory (CORS, request id, metrics hooks, problem+json, routes).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import cors from '@fastify/cors';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import type { TicketsRepo } from './db/ticketsRepo.js';
import type { EventPublisher } from './domain/ticket.js';
import type { SseGateway } from './events/gateway.js';
import { installErrorHandling } from './http/errors.js';
import { registerHealthRoutes, type ReadinessChecks } from './http/routes/health.js';
import { registerStreamRoutes } from './http/routes/stream.js';
import { registerTicketRoutes } from './http/routes/tickets.js';
import { deriveHttpKind, KIND_HEADER } from './observability/kind.js';
import type { Metrics } from './observability/metrics.js';

export interface AppDeps {
  config: Config;
  logger: Logger;
  repo: TicketsRepo;
  publisher: EventPublisher;
  gateway: SseGateway;
  metrics: Metrics;
  readiness: () => Promise<ReadinessChecks>;
}

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, metrics } = deps;
  const app = Fastify({
    loggerInstance: deps.logger,
    // one structured line per request is written by the onResponse hook below
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'requestId',
    }),
    bodyLimit: config.bodyLimitBytes,
    genReqId: (req) => {
      const given = req.headers['x-request-id'];
      return typeof given === 'string' && REQUEST_ID_RE.test(given) ? given : randomUUID();
    },
    forceCloseConnections: 'idle',
  }) as unknown as FastifyInstance;

  // Fastify ships a text/plain parser; the API only speaks JSON, so anything else must be a 415
  app.removeContentTypeParser('text/plain');

  await app.register(cors, {
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Last-Event-ID', 'X-Request-Id', 'X-Pve-Kind'],
    exposedHeaders: ['X-Request-Id', 'Location'],
    maxAge: 600,
  });

  app.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    done();
  });

  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('x-content-type-options', 'nosniff');
    done(null, payload);
  });

  app.addHook('onResponse', (request, reply, done) => {
    const route = request.routeOptions.url ?? 'unknown';
    const durationMs = reply.elapsedTime;
    const kind = deriveHttpKind({
      method: request.method,
      route: request.routeOptions.url,
      hasSince: (request.query as Record<string, unknown> | undefined)?.since !== undefined,
      header: request.headers[KIND_HEADER],
    });
    const labels = { method: request.method, route, status: String(reply.statusCode), kind };
    metrics.httpRequests.inc(labels);
    metrics.httpDuration.observe(labels, durationMs / 1000);
    request.log.info(
      {
        method: request.method,
        route,
        status: reply.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      },
      'request_completed',
    );
    done();
  });

  installErrorHandling(app);

  registerHealthRoutes(app, {
    metrics,
    metricsEnabled: config.metricsEnabled,
    readiness: deps.readiness,
  });
  registerTicketRoutes(app, {
    config,
    repo: deps.repo,
    publisher: deps.publisher,
    metrics,
    log: deps.logger,
  });
  registerStreamRoutes(app, { gateway: deps.gateway, metrics, log: deps.logger });

  return app;
}
