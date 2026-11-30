/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sseClient.ts
 * @description Streaming SSE test client over node:http with a frame parser; next(timeoutMs), close(), lastEventId.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import http from 'node:http';

export interface SseFrame {
  id?: string;
  event?: string;
  data?: string;
  retry?: string;
  comment?: string;
  raw: string;
}

export function parseBlock(block: string): SseFrame {
  const frame: SseFrame = { raw: block };
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) frame.comment = line.slice(1).trim();
    else if (line.startsWith('id: ')) frame.id = line.slice(4);
    else if (line.startsWith('event: ')) frame.event = line.slice(7);
    else if (line.startsWith('data: ')) frame.data = line.slice(6);
    else if (line.startsWith('retry: ')) frame.retry = line.slice(7);
  }
  return frame;
}

export interface ConnectOptions {
  headers?: Record<string, string>;
}

export class SseClient {
  readonly frames: SseFrame[] = [];
  lastEventId: string | undefined;
  ended = false;
  private buffer = '';
  private waiters: Array<() => void> = [];
  private consumed = 0;

  private constructor(
    private readonly req: http.ClientRequest,
    private readonly res: http.IncomingMessage,
  ) {
    res.setEncoding('utf8');
    res.on('data', (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf('\n\n')) !== -1) {
        const frame = parseBlock(this.buffer.slice(0, idx));
        this.buffer = this.buffer.slice(idx + 2);
        if (frame.id !== undefined) this.lastEventId = frame.id;
        this.frames.push(frame);
      }
      this.wake();
    });
    const finish = () => {
      this.ended = true;
      this.wake();
    };
    res.on('end', finish);
    res.on('close', finish);
    res.on('error', finish);
  }

  get status(): number {
    return this.res.statusCode ?? 0;
  }

  get headers(): http.IncomingHttpHeaders {
    return this.res.headers;
  }

  /** Opens a stream; resolves as soon as the response headers arrive (any status). */
  static connect(url: string, opts: ConnectOptions = {}): Promise<SseClient> {
    return new Promise((resolve, reject) => {
      const req = http.get(
        url,
        { headers: { accept: 'text/event-stream', ...opts.headers } },
        (res) => {
          resolve(new SseClient(req, res));
        },
      );
      req.on('error', reject);
    });
  }

  /** For non-stream responses (503, 400): reads the whole body as text. */
  async body(): Promise<string> {
    await this.waitFor(() => this.ended, 5000);
    return [...this.frames.map((f) => f.raw), this.buffer].join('');
  }

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const fn of w) fn();
  }

  private waitFor(cond: () => boolean, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (cond()) {
          clearTimeout(timer);
          resolve();
          return true;
        }
        return false;
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== tick);
        reject(
          new Error(
            `SSE wait timed out after ${timeoutMs} ms; frames so far: ${JSON.stringify(this.frames.map((f) => f.raw))}`,
          ),
        );
      }, timeoutMs);
      const tick = () => {
        if (!check()) this.waiters.push(tick);
      };
      tick();
    });
  }

  /** Next unconsumed frame (comments included) or rejects after timeoutMs. */
  async next(timeoutMs = 3000): Promise<SseFrame> {
    await this.waitFor(() => this.frames.length > this.consumed, timeoutMs);
    const frame = this.frames[this.consumed];
    this.consumed++;
    if (!frame) throw new Error('no frame');
    return frame;
  }

  /** Next frame with the given event name, skipping others (comments, retry). */
  async nextEvent(name: string, timeoutMs = 3000): Promise<SseFrame> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const frame = await this.next(Math.max(1, deadline - Date.now()));
      if (frame.event === name) return frame;
    }
  }

  /** Collects frames until `count` ticket frames were seen or the timeout expires. */
  async untilTickets(count: number, timeoutMs = 3000): Promise<SseFrame[]> {
    const out: SseFrame[] = [];
    while (out.length < count) out.push(await this.nextEvent('ticket', timeoutMs));
    return out;
  }

  waitEnded(timeoutMs = 3000): Promise<void> {
    return this.waitFor(() => this.ended, timeoutMs);
  }

  close(): void {
    this.req.destroy();
    this.res.destroy();
  }
}
