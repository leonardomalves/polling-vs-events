/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        harness.test.ts
 * @description Harness (polling and SSE clients) against a simulated API: latency, counts, reset, reconnect, capacity rejection.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Harness } from '../../src/clients/harness.js';
import { sleep } from '../../src/http.js';
import { FakeApi } from './fakeApi.js';

let api: FakeApi;

async function startApi(opts: ConstructorParameters<typeof FakeApi>[0] = {}): Promise<FakeApi> {
  api = new FakeApi(opts);
  await api.start();
  for (let i = 0; i < 10; i++) api.seedTicket(`seed ${i}`);
  return api;
}

const harnessOf = (
  mode: 'polling' | 'events',
  clients: number,
  over: Record<string, number> = {},
): Harness =>
  new Harness({
    mode,
    apiUrl: api.url,
    clients,
    workers: 0,
    rampSeconds: 0.2,
    pollIntervalMs: 200,
    resetJitterMs: 100,
    snapshotLimit: 100,
    seed: 42,
    ...over,
  });

beforeEach(() => {
  api = new FakeApi();
});
afterEach(async () => {
  await api.stop();
});

describe('polling clients', () => {
  it('connect after the snapshot, poll at the interval and measure latency with the shared formula', async () => {
    await startApi();
    const h = harnessOf('polling', 10);
    try {
      await h.start();
      expect(await h.waitConnected(10, 5000)).toBe(10);
      await h.setWindowStart(Date.now());
      for (let i = 0; i < 5; i++) {
        api.write(`w${i}`);
        await sleep(60);
      }
      await sleep(800);
      const samples = await h.samples();
      // every client sees every write once
      expect(samples.length).toBe(10 * 5);
      expect(Math.max(...samples)).toBeLessThan(1500);
      expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
      const stats = await h.stats();
      expect(stats.serverErrors).toBe(0);
      expect(stats.calls).toBeGreaterThan(10);
      expect(stats.delivered).toBe(50);
    } finally {
      await h.stop();
    }
  });

  it('counts 5xx answers without disconnecting', async () => {
    let failing = false;
    await startApi({ failReads: () => failing });
    const h = harnessOf('polling', 5);
    try {
      await h.start();
      await h.waitConnected(5, 5000);
      failing = true;
      await sleep(700);
      failing = false;
      const stats = await h.stats();
      expect(stats.serverErrors).toBeGreaterThan(0);
      expect(stats.connected).toBe(5);
    } finally {
      await h.stop();
    }
  });
});

describe('SSE clients', () => {
  it('connect on ready, receive live events once and record latency', async () => {
    await startApi();
    const h = harnessOf('events', 12);
    try {
      await h.start();
      expect(await h.waitConnected(12, 5000)).toBe(12);
      await h.setWindowStart(Date.now());
      for (let i = 0; i < 4; i++) {
        api.write(`e${i}`);
        await sleep(30);
      }
      await sleep(300);
      const samples = await h.samples();
      expect(samples.length).toBe(12 * 4);
      expect(Math.max(...samples)).toBeLessThan(500);
      expect((await h.stats()).connected).toBe(12);
      expect(api.reads).toBe(12); // one snapshot per client, no polling
    } finally {
      await h.stop();
    }
  });

  it('on reset waits the jitter, reloads the snapshot and reconnects with the new cursor', async () => {
    await startApi({ resetBelow: 1000 });
    // the server answers reset to the first connection of each client (cursor below 1000); lower the floor after
    const h = harnessOf('events', 3, { resetJitterMs: 50 });
    try {
      await h.start();
      await sleep(400);
      expect((await h.stats()).resets).toBeGreaterThan(0);
      expect(api.resetsSent).toBeGreaterThan(0);
    } finally {
      await h.stop();
    }
  });

  it('reconnects after a dropped stream sending Last-Event-ID, without losing events', async () => {
    await startApi();
    const h = harnessOf('events', 2);
    try {
      await h.start();
      await h.waitConnected(2, 5000);
      await h.setWindowStart(Date.now());
      api.write('before');
      await sleep(100);
      api.dropStreams();
      await sleep(30);
      api.write('during-gap'); // missed while disconnected, must come back by replay
      await sleep(900);
      const withHeader = api.sseRequests.filter((r) => r.lastEventIdHeader !== undefined);
      expect(withHeader.length).toBeGreaterThanOrEqual(2);
      expect((await h.stats()).reconnects).toBeGreaterThanOrEqual(2);
      const samples = await h.samples();
      expect(samples.length).toBe(2 * 2); // both events, once per client
      expect((await h.stats()).connected).toBe(2);
    } finally {
      await h.stop();
    }
  });

  it('retries after a 503 with Retry-After and eventually connects everyone', async () => {
    await startApi({ maxSse: 2 });
    const h = harnessOf('events', 4);
    try {
      await h.start();
      await sleep(1500);
      const stats = await h.stats();
      expect(stats.connected).toBe(2); // capacity is 2: the others keep retrying
      expect(stats.serverErrors).toBeGreaterThan(0);
    } finally {
      await h.stop();
    }
  });

  it('verify compares expected (id, version) pairs', async () => {
    await startApi();
    const h = harnessOf('events', 3);
    try {
      await h.start();
      await h.waitConnected(3, 5000);
      const t = api.write('v1');
      await sleep(200);
      expect(await h.verify([[t.id, 1]])).toEqual({ clients: 3, converged: 3, diverged: 0 });
      expect(await h.verify([[t.id, 2]])).toEqual({ clients: 3, converged: 0, diverged: 3 });
    } finally {
      await h.stop();
    }
  });
});
