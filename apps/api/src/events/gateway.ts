/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        gateway.ts
 * @description SSE gateway: admission, replay and live registration in one tick, broadcast, heartbeat, slow-client guard, shutdown.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import {
  encodeReady,
  encodeReset,
  encodeRetry,
  encodeTicketFrame,
  HEARTBEAT_FRAME,
  type ResetReason,
} from '../domain/sseFrame.js';
import type { ReplayStore, TicketEvent } from '../domain/ticket.js';
import type { Metrics } from '../observability/metrics.js';

export interface GatewayConfig {
  retryMs: number;
  heartbeatSeconds: number;
  maxConnections: number;
  maxBufferedBytes: number;
}

type DropReason = 'slow' | 'error' | 'shutdown';

interface Connection {
  res: ServerResponse;
  openedAt: number;
  dropped: boolean;
}

export class SseGateway {
  private readonly connections = new Set<Connection>();
  private heartbeat: NodeJS.Timeout | undefined;
  private closing = false;
  private readonly onClosed: Array<(durationSeconds: number) => void> = [];

  constructor(
    private readonly cfg: GatewayConfig,
    private readonly buffer: ReplayStore,
    private readonly metrics: Metrics,
    private readonly log: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.connections.size;
  }

  get isClosing(): boolean {
    return this.closing;
  }

  get atCapacity(): boolean {
    return this.connections.size >= this.cfg.maxConnections;
  }

  /** Registers a callback fired with the lifetime of every closed connection (for HTTP metrics). */
  onConnectionClosed(cb: (durationSeconds: number) => void): void {
    this.onClosed.push(cb);
  }

  startHeartbeat(): void {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => this.sendHeartbeat(), this.cfg.heartbeatSeconds * 1000);
    this.heartbeat.unref();
  }

  /**
   * Opens the stream on an already-hijacked response. Everything from the replay computation to the
   * registration in the live set is synchronous (no await), so no live event can overtake the replay.
   */
  open(
    req: IncomingMessage,
    res: ServerResponse,
    lastId: number | undefined,
    extraHeaders: Record<string, string | number | string[]>,
  ): void {
    res.writeHead(200, {
      ...extraHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    req.socket.setNoDelay(true);
    req.socket.setTimeout(0);

    let out = encodeRetry(this.cfg.retryMs);
    let replayed = 0;
    if (lastId === undefined) {
      this.metrics.sseReplayRequests.inc({ result: 'none' });
      out += encodeReady({ replay: 'none', replayed: 0, floor: this.buffer.coverageFloorId });
    } else {
      const result = this.buffer.since(lastId);
      if (result.kind === 'replay') {
        this.metrics.sseReplayRequests.inc({ result: 'replayed' });
        replayed = result.events.length;
        out += encodeReady({ replay: 'replayed', replayed, floor: this.buffer.coverageFloorId });
        for (const e of result.events) out += encodeTicketFrame(e);
        this.metrics.sseEventsSent.inc(replayed);
      } else {
        this.metrics.sseReplayRequests.inc({ result: 'reset' });
        out += encodeReset(result.reason, result.cursor);
      }
    }
    this.log.debug({ lastId, replayed }, 'sse_replay');

    const conn: Connection = { res, openedAt: this.now(), dropped: false };
    res.on('error', () => this.drop(conn, 'error'));
    res.on('close', () => this.release(conn));
    this.connections.add(conn);
    res.write(out);
  }

  /** Fan-out of a live event to every open connection. */
  broadcast(event: TicketEvent): void {
    const frame = Buffer.from(encodeTicketFrame(event));
    let written = 0;
    for (const conn of [...this.connections]) {
      if (conn.res.writableLength > this.cfg.maxBufferedBytes) {
        this.drop(conn, 'slow');
        continue;
      }
      if (this.safeWrite(conn, frame)) written++;
    }
    this.metrics.sseEventsSent.inc(written);
    this.metrics.sseEventLag.observe(Math.max(0, this.now() - event.emittedAt) / 1000);
  }

  /** Tells every client to reload its snapshot (subscription gap). The connections stay open. */
  broadcastReset(reason: ResetReason, cursor: number): void {
    const frame = encodeReset(reason, cursor);
    for (const conn of [...this.connections]) this.safeWrite(conn, frame);
  }

  /**
   * Graceful shutdown (docs/03, section 11): refuse new connections, repeat `retry:`, and close the
   * remaining streams once the grace period ends or the last client leaves, whichever comes first.
   */
  async shutdown(graceMs: number): Promise<void> {
    this.closing = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    const retry = encodeRetry(this.cfg.retryMs);
    for (const conn of [...this.connections]) this.safeWrite(conn, retry);
    const deadline = this.now() + graceMs;
    while (this.connections.size > 0 && this.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    for (const conn of [...this.connections]) {
      this.drop(conn, 'shutdown');
    }
  }

  private sendHeartbeat(): void {
    for (const conn of [...this.connections]) {
      if (conn.res.writableLength > this.cfg.maxBufferedBytes) {
        this.drop(conn, 'slow');
        continue;
      }
      this.safeWrite(conn, HEARTBEAT_FRAME);
    }
  }

  private safeWrite(conn: Connection, data: string | Buffer): boolean {
    if (conn.dropped || conn.res.destroyed || conn.res.writableEnded) return false;
    try {
      conn.res.write(data);
      return true;
    } catch {
      this.drop(conn, 'error');
      return false;
    }
  }

  private drop(conn: Connection, reason: DropReason): void {
    if (conn.dropped) return;
    conn.dropped = true;
    this.metrics.sseClientsDropped.inc({ reason });
    this.log.warn({ reason }, 'sse_dropped');
    if (reason === 'shutdown') {
      // let the buffered frames drain, then close the stream
      conn.res.end();
    } else {
      conn.res.destroy();
    }
    this.release(conn);
  }

  private release(conn: Connection): void {
    if (!this.connections.delete(conn)) return;
    const seconds = Math.max(0, this.now() - conn.openedAt) / 1000;
    for (const cb of this.onClosed) cb(seconds);
  }
}
