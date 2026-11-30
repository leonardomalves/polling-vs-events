/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        stream.ts
 * @description GET /stream: cursor selection, capacity admission and hijack into the SSE gateway.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { selectLastEventId } from '../../domain/cursor.js';
import type { SseGateway } from '../../events/gateway.js';
import type { Metrics } from '../../observability/metrics.js';
import { AppError } from '../errors.js';

export interface StreamRoutesDeps {
  gateway: SseGateway;
  metrics: Metrics;
  log: Logger;
}

export function registerStreamRoutes(app: FastifyInstance, deps: StreamRoutesDeps): void {
  const { gateway, metrics, log } = deps;

  app.get('/stream', (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const header = request.headers['last-event-id'];
    const selected = selectLastEventId(header, query.lastEventId);
    if (selected.kind === 'invalid') {
      throw new AppError(
        'invalid_cursor',
        'Last-Event-ID and lastEventId must be non-negative decimal integers',
      );
    }
    if (gateway.isClosing || gateway.atCapacity) {
      metrics.sseRejected.inc();
      log.warn({ requestId: request.id, connections: gateway.size }, 'sse_rejected');
      throw new AppError('sse_capacity_exceeded', 'SSE connection capacity reached', {
        headers: { 'Retry-After': '5' },
      });
    }

    // CORS and x-request-id headers were set by hooks; hijack skips the response hooks, so copy them
    const inherited: Record<string, string | number | string[]> = {};
    for (const [k, v] of Object.entries(reply.getHeaders())) {
      if (v !== undefined) inherited[k] = v;
    }
    const startedAt = process.hrtime.bigint();
    reply.hijack();
    gateway.open(
      request.raw,
      reply.raw,
      selected.kind === 'ok' ? selected.value : undefined,
      inherited,
    );
    metrics.httpRequests.inc({ method: 'GET', route: '/stream', status: '200', kind: 'other' });
    reply.raw.once('close', () => {
      const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
      metrics.httpDuration.observe(
        { method: 'GET', route: '/stream', status: '200', kind: 'other' },
        seconds,
      );
    });
  });
}
