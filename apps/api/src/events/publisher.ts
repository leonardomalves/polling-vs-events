/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        publisher.ts
 * @description Redis PUBLISH adapter and the post-commit publication with timeout (docs/03, 7.3).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { EventPublisher, Ticket, TicketEvent } from '../domain/ticket.js';
import type { Metrics } from '../observability/metrics.js';

/** Dedicated publisher connection: no offline queue, so a dead Redis fails fast instead of piling up. */
export function createPublisherClient(url: string, onError?: (err: Error) => void): Redis {
  const client = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectionName: 'pve-api-publisher',
    retryStrategy: (times) => Math.min(times * 500, 3000),
  });
  client.on('error', (err: Error) => onError?.(err));
  return client;
}

export class RedisPublisher implements EventPublisher {
  constructor(
    private readonly client: Pick<Redis, 'publish'>,
    private readonly channel: string,
  ) {}

  async publish(event: TicketEvent): Promise<void> {
    await this.client.publish(this.channel, JSON.stringify(event));
  }
}

export interface AfterCommitDeps {
  publisher: EventPublisher;
  metrics: Metrics;
  log: Logger;
  timeoutMs: number;
  now?: () => number;
}

/**
 * Publishes after the commit. Never throws: a failure or a timeout is counted and logged, and the
 * commit stands (documented dual-write limitation).
 */
export async function publishAfterCommit(
  deps: AfterCommitDeps,
  type: TicketEvent['type'],
  ticket: Ticket,
): Promise<void> {
  const event: TicketEvent = {
    id: ticket.changeSeq,
    type,
    ticket,
    emittedAt: (deps.now ?? Date.now)(),
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      deps.publisher.publish(event),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('publish timeout')), deps.timeoutMs);
      }),
    ]);
    deps.metrics.eventsPublished.inc({ result: 'ok' });
  } catch (err) {
    deps.metrics.eventsPublished.inc({ result: 'error' });
    deps.log.error({ err, ticketId: ticket.id }, 'publish_failed'); // does not undo the commit
  } finally {
    if (timer) clearTimeout(timer);
  }
}
