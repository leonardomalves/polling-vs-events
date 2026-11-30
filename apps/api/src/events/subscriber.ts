/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        subscriber.ts
 * @description Redis Pub/Sub subscriber: feeds the replay buffer and the gateway; on reconnection raises the floor and resets clients.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { parseTicketEvent } from '../domain/ticket.js';
import type { ReplayStore } from '../domain/ticket.js';
import type { Metrics } from '../observability/metrics.js';

/** Subscriber connection: linear backoff capped at 3 s (docs/03, section 10). */
export function createSubscriberClient(url: string, onError?: (err: Error) => void): Redis {
  const client = new Redis(url, {
    connectionName: 'pve-api-subscriber',
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(times * 500, 3000),
  });
  client.on('error', (err: Error) => onError?.(err));
  return client;
}

export interface SubscriberSink {
  broadcast(event: import('../domain/ticket.js').TicketEvent): void;
  broadcastReset(reason: 'subscriber_gap', cursor: number): void;
}

export interface SubscriberDeps {
  client: Redis;
  channel: string;
  buffer: ReplayStore;
  sink: SubscriberSink;
  currentCursor: () => Promise<number>;
  metrics: Metrics;
  log: Logger;
}

export class EventSubscriber {
  private started = false;
  private connected = false;
  private gapInFlight = false;

  constructor(private readonly d: SubscriberDeps) {
    d.client.on('message', (_channel: string, message: string) => this.onMessage(message));
    d.client.on('ready', () => {
      if (this.started) void this.onReconnect();
    });
    d.client.on('close', () => {
      this.connected = false;
    });
  }

  get isConnected(): boolean {
    return this.connected && this.d.client.status === 'ready';
  }

  /**
   * Boot sequence (docs/03, 7.5): subscribe first, read the floor afterwards, so that no event with
   * id > cursor can slip between the two steps.
   */
  async start(): Promise<void> {
    await this.d.client.subscribe(this.d.channel);
    this.connected = true;
    const cursor = await this.d.currentCursor();
    this.d.buffer.raiseFloor(cursor);
    this.started = true;
    this.d.log.info({ floor: cursor }, 'subscriber_ready');
  }

  async stop(): Promise<void> {
    this.started = false;
    this.connected = false;
    this.d.client.disconnect();
  }

  private onMessage(message: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      parsed = undefined;
    }
    const event = parseTicketEvent(parsed);
    if (event === null) {
      this.d.metrics.eventsReceived.inc({ result: 'invalid' });
      this.d.log.warn({ bytes: message.length }, 'event_invalid');
      return;
    }
    this.d.metrics.eventsReceived.inc({ result: 'ok' });
    this.d.buffer.push(event); // buffer first: a reconnecting client must find it in the replay
    this.d.sink.broadcast(event);
  }

  /** After a drop: re-subscribe explicitly (idempotent), read the cursor, raise the floor, reset clients. */
  private async onReconnect(): Promise<void> {
    if (this.gapInFlight) return;
    this.gapInFlight = true;
    try {
      // Postgres may be down at the same time: keep trying, the floor must be raised before trusting replay.
      for (let attempt = 1; this.started && attempt <= 30; attempt++) {
        try {
          await this.d.client.subscribe(this.d.channel);
          this.connected = true;
          const cursor = await this.d.currentCursor();
          this.d.buffer.raiseFloor(cursor);
          this.d.sink.broadcastReset('subscriber_gap', cursor);
          this.d.log.warn({ floor: cursor }, 'subscriber_gap');
          this.d.log.info({ floor: cursor }, 'subscriber_ready');
          return;
        } catch (err) {
          this.d.log.error({ err, attempt }, 'subscriber_gap_retry');
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    } finally {
      this.gapInFlight = false;
    }
  }
}
