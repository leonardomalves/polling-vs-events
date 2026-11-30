/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        harness.ts
 * @description Harness: spreads CLIENTS simulated clients over worker threads (or in-thread for tests) and aggregates stats and samples.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Worker } from 'node:worker_threads';
import { ClientHost } from './host.js';
import type { HostMode, HostOptions, VerifyResult } from './host.js';
import { newCounters } from './common.js';
import type { ClientCounters } from './common.js';
import { sleep } from '../http.js';

export interface HarnessOptions {
  mode: HostMode;
  apiUrl: string;
  clients: number;
  /** worker_threads to use; 0 runs everything in the calling thread (tests). */
  workers: number;
  rampSeconds: number;
  pollIntervalMs: number;
  resetJitterMs: number;
  snapshotLimit: number;
  seed: number;
}

interface HostHandle {
  start(): Promise<void>;
  setWindowStart(startMs: number): Promise<void>;
  stats(): Promise<ClientCounters>;
  samples(): Promise<Float64Array>;
  verify(expected: Array<[string, number]>): Promise<VerifyResult>;
  stop(): Promise<void>;
}

class InlineHandle implements HostHandle {
  private readonly host: ClientHost;
  constructor(opts: HostOptions) {
    this.host = new ClientHost(opts);
  }
  start = async (): Promise<void> => this.host.start();
  setWindowStart = async (ms: number): Promise<void> => this.host.setWindowStart(ms);
  stats = async (): Promise<ClientCounters> => this.host.stats();
  samples = async (): Promise<Float64Array> => this.host.samples();
  verify = async (expected: Array<[string, number]>): Promise<VerifyResult> =>
    this.host.verify(expected);
  stop = async (): Promise<void> => this.host.stop();
}

class WorkerHandle implements HostHandle {
  private readonly worker: Worker;
  private seq = 0;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();

  constructor(opts: HostOptions) {
    this.worker = new Worker(new URL('./clientWorker.js', import.meta.url), { workerData: opts });
    this.worker.on('message', (msg: { id: number; result: unknown }) => {
      const p = this.pending.get(msg.id);
      if (p) {
        this.pending.delete(msg.id);
        p.resolve(msg.result);
      }
    });
    const fail = (err: Error): void => {
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
    this.worker.on('error', fail);
    this.worker.on('exit', (code) => {
      if (code !== 0) fail(new Error(`worker encerrou com código ${code}`));
    });
  }

  private call<T>(msg: Record<string, unknown>): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...msg });
    });
  }

  start = async (): Promise<void> => void (await this.call({ type: 'start' }));
  setWindowStart = async (startMs: number): Promise<void> =>
    void (await this.call({ type: 'window', startMs }));
  stats = (): Promise<ClientCounters> => this.call({ type: 'stats' });
  samples = (): Promise<Float64Array> => this.call({ type: 'samples' });
  verify = (expected: Array<[string, number]>): Promise<VerifyResult> =>
    this.call({ type: 'verify', expected });
  stop = async (): Promise<void> => {
    try {
      await this.call({ type: 'stop' });
    } finally {
      await this.worker.terminate();
    }
  };
}

/** Assigns client index `i` to host `i % hosts`, so each host gets an even slice of the ramp. */
export function partitionIndices(clients: number, hosts: number): number[][] {
  const n = Math.max(1, hosts);
  const out: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < clients; i++) (out[i % n] as number[]).push(i);
  return out.filter((g) => g.length > 0);
}

export function sumCounters(list: readonly ClientCounters[]): ClientCounters {
  const total = newCounters();
  for (const c of list) {
    total.connected += c.connected;
    total.calls += c.calls;
    total.serverErrors += c.serverErrors;
    total.networkErrors += c.networkErrors;
    total.resets += c.resets;
    total.reconnects += c.reconnects;
    total.delivered += c.delivered;
  }
  return total;
}

export class Harness {
  private readonly handles: HostHandle[];

  constructor(private readonly opts: HarnessOptions) {
    const groups = partitionIndices(opts.clients, Math.max(1, opts.workers));
    this.handles = groups.map((indices) => {
      const hostOpts: HostOptions = {
        mode: opts.mode,
        apiUrl: opts.apiUrl,
        indices,
        totalClients: opts.clients,
        rampSeconds: opts.rampSeconds,
        pollIntervalMs: opts.pollIntervalMs,
        resetJitterMs: opts.resetJitterMs,
        snapshotLimit: opts.snapshotLimit,
        seed: opts.seed,
      };
      return opts.workers > 0 ? new WorkerHandle(hostOpts) : new InlineHandle(hostOpts);
    });
  }

  async start(): Promise<void> {
    await Promise.all(this.handles.map((h) => h.start()));
  }

  async setWindowStart(startMs: number): Promise<void> {
    await Promise.all(this.handles.map((h) => h.setWindowStart(startMs)));
  }

  async stats(): Promise<ClientCounters> {
    return sumCounters(await Promise.all(this.handles.map((h) => h.stats())));
  }

  /** Concatenation of the latency samples of every host. */
  async samples(): Promise<Float64Array> {
    const parts = await Promise.all(this.handles.map((h) => h.samples()));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const merged = new Float64Array(total);
    let off = 0;
    for (const p of parts) {
      merged.set(p, off);
      off += p.length;
    }
    return merged;
  }

  async verify(expected: Array<[string, number]>): Promise<VerifyResult> {
    const parts = await Promise.all(this.handles.map((h) => h.verify(expected)));
    return parts.reduce(
      (a, p) => ({
        clients: a.clients + p.clients,
        converged: a.converged + p.converged,
        diverged: a.diverged + p.diverged,
      }),
      { clients: 0, converged: 0, diverged: 0 },
    );
  }

  /**
   * Waits until `target` fraction of clients is connected or the timeout elapses; returns the last connected count.
   */
  async waitConnected(target: number, timeoutMs: number): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    let last = 0;
    while (Date.now() < deadline) {
      last = (await this.stats()).connected;
      if (last >= target) return last;
      await sleep(250);
    }
    return last;
  }

  async stop(): Promise<void> {
    await Promise.allSettled(this.handles.map((h) => h.stop()));
  }
}
