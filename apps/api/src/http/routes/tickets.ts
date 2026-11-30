/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        tickets.ts
 * @description Ticket routes: create, update (RN-007 with optimistic version), get, list by cursor, snapshot.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import type { Config } from '../../config.js';
import type { TicketsRepo } from '../../db/ticketsRepo.js';
import { parseCursor, parseLimit } from '../../domain/cursor.js';
import {
  canTransition,
  isUuid,
  validateCreate,
  validateUpdate,
  type EventPublisher,
  type Ticket,
} from '../../domain/ticket.js';
import { publishAfterCommit } from '../../events/publisher.js';
import type { Metrics } from '../../observability/metrics.js';
import { AppError } from '../errors.js';

export interface TicketRoutesDeps {
  config: Config;
  repo: TicketsRepo;
  publisher: EventPublisher;
  metrics: Metrics;
  log: Logger;
}

function requireId(request: FastifyRequest): string {
  const id = (request.params as { id?: unknown }).id;
  if (!isUuid(id)) {
    throw new AppError('validation_error', 'Invalid path parameter', {
      errors: [{ path: 'params.id', message: 'must be a UUID' }],
    });
  }
  return id;
}

export function registerTicketRoutes(app: FastifyInstance, deps: TicketRoutesDeps): void {
  const { config, repo } = deps;
  const publish = (type: 'ticket.created' | 'ticket.updated', ticket: Ticket) =>
    publishAfterCommit(
      {
        publisher: deps.publisher,
        metrics: deps.metrics,
        log: deps.log,
        timeoutMs: config.publishTimeoutMs,
      },
      type,
      ticket,
    );

  app.get('/tickets', async (request) => {
    const q = request.query as Record<string, unknown>;
    const limit = parseLimit(q.limit, config.ticketsPageDefault, config.ticketsPageMax);
    if (limit === null) {
      throw new AppError('validation_error', 'Invalid query parameter', {
        errors: [
          {
            path: 'query.limit',
            message: `must be an integer between 1 and ${config.ticketsPageMax}`,
          },
        ],
      });
    }
    if (q.since === undefined) {
      const items = await repo.snapshot(limit);
      return { items, cursor: items.at(-1)?.changeSeq ?? 0, hasMore: false };
    }
    const since = parseCursor(q.since);
    if (since === null) {
      throw new AppError('invalid_cursor', 'since must be a non-negative decimal integer');
    }
    const rows = await repo.listSince(since, limit);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return { items, cursor: items.at(-1)?.changeSeq ?? since, hasMore };
  });

  app.post('/tickets', async (request, reply) => {
    const parsed = validateCreate(request.body);
    if (!parsed.ok) {
      throw new AppError('validation_error', 'Invalid request body', { errors: parsed.errors });
    }
    const ticket = await repo.insert(parsed.value);
    await publish('ticket.created', ticket);
    return reply.code(201).header('Location', `/tickets/${ticket.id}`).send(ticket);
  });

  app.get('/tickets/:id', async (request) => {
    const id = requireId(request);
    const ticket = await repo.getById(id);
    if (!ticket) throw new AppError('not_found', 'Ticket not found');
    return ticket;
  });

  app.patch('/tickets/:id', async (request) => {
    const id = requireId(request);
    const parsed = validateUpdate(request.body);
    if (!parsed.ok) {
      throw new AppError('validation_error', 'Invalid request body', { errors: parsed.errors });
    }
    const { expectedVersion, ...fields } = parsed.value;
    let versionToMatch = expectedVersion;
    let probed = false;

    // docs/03, 7.2: the transition is validated against the version the UPDATE will actually touch
    if (fields.status !== undefined) {
      const probe = await repo.updateProbe(id);
      probed = true;
      if (!probe) throw new AppError('not_found', 'Ticket not found');
      if (expectedVersion !== undefined && expectedVersion !== probe.version) {
        throw new AppError(
          'version_conflict',
          'expectedVersion does not match the current version',
        );
      }
      if (!canTransition(probe.status, fields.status)) {
        throw new AppError('invalid_transition', `${probe.status} cannot go to ${fields.status}`);
      }
      versionToMatch = probe.version;
    }

    const ticket = await repo.update(id, {
      ...fields,
      ...(versionToMatch !== undefined ? { expectedVersion: versionToMatch } : {}),
    });
    if (!ticket) {
      if (probed) {
        throw new AppError('version_conflict', 'The ticket changed concurrently; retry');
      }
      const probe = await repo.updateProbe(id); // distinguishes 404 from 409
      if (!probe) throw new AppError('not_found', 'Ticket not found');
      throw new AppError('version_conflict', 'expectedVersion does not match the current version');
    }
    await publish('ticket.updated', ticket);
    return ticket;
  });
}
