/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        docker.test.ts
 * @description DockerClient and StatsSampler against a simulated Docker Engine API on a unix socket.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DockerClient, StatsSampler } from '../../src/samplers/dockerStats.js';
import { sleep } from '../../src/http.js';

let server: Server;
let unixServer: Server | null = null;
let dir: string;
let socketPath: string;
let endpoint: string;
const requests: string[] = [];
let usage = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'pve-docker-'));
  socketPath = path.join(dir, 'docker.sock');
  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    requests.push(`${req.method} ${req.url}`);
    const url = req.url ?? '';
    const send = (status: number, body?: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (url === '/version') return send(200, { Version: '99.1.0' });
    if (url === '/info')
      return send(200, { NCPU: 6, MemTotal: 8 * 1024 ** 3, OperatingSystem: 'Fake OS' });
    if (url.startsWith('/containers/known/json')) return send(200, {});
    if (url.startsWith('/containers/missing')) return send(404, { message: 'No such container' });
    if (url.startsWith('/containers/known/stats')) {
      usage += 5e8;
      return send(200, {
        read: new Date().toISOString(),
        cpu_stats: { cpu_usage: { total_usage: usage }, online_cpus: 6 },
        memory_stats: { usage: 1000, stats: { inactive_file: 400 } },
      });
    }
    if (url.startsWith('/containers/nocpu/stats'))
      return send(200, { read: new Date().toISOString() });
    if (req.method === 'POST' && url.startsWith('/containers/known/stop')) return send(204);
    if (req.method === 'POST' && url.startsWith('/containers/known/start')) return send(304);
    if (req.method === 'POST' && url.startsWith('/containers/known/restart')) return send(204);
    if (req.method === 'POST' && url.startsWith('/containers/broken/'))
      return send(500, { message: 'boom' });
    send(404, { message: 'unknown' });
  };
  server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `tcp://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (process.platform !== 'win32') {
    unixServer = createServer(handler);
    await new Promise<void>((resolve) => unixServer?.listen(socketPath, resolve));
  }
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  unixServer?.closeAllConnections();
  await new Promise<void>((resolve) =>
    unixServer ? unixServer.close(() => resolve()) : resolve(),
  );
  rmSync(dir, { recursive: true, force: true });
});

describe('DockerClient', () => {
  it('reads version, info and container existence', async () => {
    const docker = new DockerClient(endpoint);
    try {
      expect(await docker.version()).toBe('99.1.0');
      expect(await docker.info()).toEqual({ ncpu: 6, memBytes: 8 * 1024 ** 3, os: 'Fake OS' });
      expect(await docker.exists('known')).toBe(true);
      expect(await docker.exists('missing')).toBe(false);
    } finally {
      await docker.close();
    }
  });

  it('reads stats with stream=false: CPU counter, cache-free memory, CPU count', async () => {
    const docker = new DockerClient(endpoint);
    try {
      const s = await docker.stats('known');
      expect(s.totalUsageNs).toBeGreaterThan(0);
      expect(s.memBytes).toBe(600);
      expect(s.onlineCpus).toBe(6);
      expect(requests).toContain('GET /containers/known/stats?stream=false');
      await expect(docker.stats('missing')).rejects.toThrow(/HTTP 404/);
      await expect(docker.stats('nocpu')).rejects.toThrow(/total_usage/);
    } finally {
      await docker.close();
    }
  });

  it('controls containers and reports failures', async () => {
    const docker = new DockerClient(endpoint);
    try {
      await docker.stop('known', 3);
      await docker.start('known');
      await docker.restart('known', 3);
      expect(requests).toContain('POST /containers/known/stop?t=3');
      expect(requests).toContain('POST /containers/known/restart?t=3');
      await expect(docker.stop('broken')).rejects.toThrow(/stop broken: HTTP 500/);
      await expect(docker.start('broken')).rejects.toThrow(/start broken: HTTP 500/);
      await expect(docker.restart('broken')).rejects.toThrow(/restart broken: HTTP 500/);
    } finally {
      await docker.close();
    }
  });
});

describe('DockerClient over a unix socket', () => {
  // AF_UNIX listening is not available in every Windows environment; the behavior is OS-level, not test-level
  it.runIf(process.platform !== 'win32')(
    'talks to the engine through the socket path',
    async () => {
      const docker = new DockerClient(socketPath);
      try {
        expect(await docker.version()).toBe('99.1.0');
        expect((await docker.stats('known')).onlineCpus).toBe(6);
      } finally {
        await docker.close();
      }
    },
  );
});

describe('StatsSampler', () => {
  it('samples each container about once per interval and records errors without stopping', async () => {
    const docker = new DockerClient(endpoint);
    const sampler = new StatsSampler(docker, ['known', 'missing'], 100);
    try {
      sampler.start();
      sampler.start(); // idempotent
      await sleep(550);
      await sampler.stop();
      expect(sampler.samplesOf('known').length).toBeGreaterThanOrEqual(3);
      expect(sampler.samplesOf('missing')).toHaveLength(0);
      expect(sampler.errorOf('missing')).toContain('404');
      expect(sampler.errorOf('known')).toBeUndefined();
      expect(sampler.samplesOf('unlisted')).toEqual([]);
    } finally {
      await docker.close();
    }
  });
});
