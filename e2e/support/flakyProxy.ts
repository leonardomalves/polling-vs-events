/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        flakyProxy.ts
 * @description HTTP forward proxy for tests that can cut every open socket and refuse new ones on demand.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import http from 'node:http';
import type { Socket } from 'node:net';

export interface FlakyProxy {
  readonly port: number;
  /** Destroys every open socket and refuses new connections until `restore()`. */
  cut(): void;
  restore(): void;
  stop(): Promise<void>;
}

/**
 * Plain-HTTP forward proxy. The browser is launched with this proxy so that a real network
 * failure (TCP reset, then connection refused) can be injected, which `context.setOffline` does
 * not do for an already-open SSE stream (docs/04, 4.4).
 */
export async function startFlakyProxy(port: number): Promise<FlakyProxy> {
  let down = false;
  const sockets = new Set<Socket>();

  const server = http.createServer((req, res) => {
    if (down || !req.url) {
      req.socket.destroy();
      return;
    }
    let target: URL;
    try {
      target = new URL(req.url);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    const upstream = http.request(
      {
        host: target.hostname,
        port: target.port || 80,
        path: `${target.pathname}${target.search}`,
        method: req.method,
        headers,
      },
      (upRes) => {
        res.writeHead(upRes.statusCode ?? 502, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.on('error', () => res.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on('connection', (socket) => {
    if (down) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  return {
    port,
    cut() {
      down = true;
      for (const s of sockets) s.destroy();
      sockets.clear();
    },
    restore() {
      down = false;
    },
    stop() {
      for (const s of sockets) s.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
