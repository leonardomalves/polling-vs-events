/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        host.ts
 * @description ClientHost: runs a group of simulated clients (one mode) in the current thread; used directly and inside worker threads.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Agent } from 'undici';
import { mulberry32 } from '../seed.js';
import { LatencyRecorder, newClientState, newCounters } from './common.js';
import type { ClientContext, ClientCounters, ClientState } from './common.js';
import { runPollingClient } from './pollingClients.js';
import { runSseClient } from './sseClients.js';

export type HostMode = 'polling' | 'events';

export interface HostOptions {
  mode: HostMode;
  apiUrl: string;
  /** Global client indices this host runs. */
  indices: number[];
  /** Total clients of the run (used to spread the connection ramp). */
  totalClients: number;
  rampSeconds: number;
  pollIntervalMs: number;
  resetJitterMs: number;
  snapshotLimit: number;
  /** Seed of the per-client random sources. */
  seed: number;
}

export interface VerifyResult {
  clients: number;
  converged: number;
  diverged: number;
}

/** Delay of client `index` so connections ramp uniformly over `rampSeconds`. */
export function rampDelayMs(index: number, total: number, rampSeconds: number): number {
  if (total <= 0) return 0;
  return Math.floor((index / total) * rampSeconds * 1000);
}

export class ClientHost {
  readonly counters: ClientCounters = newCounters();
  private readonly recorder = new LatencyRecorder();
  private readonly controller = new AbortController();
  private readonly states: ClientState[];
  private dispatcher: Agent | null = null;
  private running: Promise<unknown>[] = [];

  constructor(private readonly opts: HostOptions) {
    this.states = opts.indices.map((i) => newClientState(i));
  }

  get clientCount(): number {
    return this.states.length;
  }

  start(): void {
    const o = this.opts;
    this.dispatcher = new Agent({
      // polling shares a bounded keep-alive pool; each SSE stream needs its own socket
      connections: o.mode === 'polling' ? Math.min(Math.max(this.states.length, 1), 128) : null,
      pipelining: 1,
      keepAliveTimeout: 30_000,
      connect: { timeout: 30_000 },
    });
    for (const state of this.states) {
      const ctx: ClientContext = {
        apiUrl: o.apiUrl,
        dispatcher: this.dispatcher,
        recorder: this.recorder,
        counters: this.counters,
        signal: this.controller.signal,
        now: Date.now,
        random: mulberry32(o.seed + state.index * 7919),
        snapshotLimit: o.snapshotLimit,
      };
      const startDelayMs = rampDelayMs(state.index, o.totalClients, o.rampSeconds);
      const run =
        o.mode === 'polling'
          ? runPollingClient(ctx, state, { startDelayMs, pollIntervalMs: o.pollIntervalMs })
          : runSseClient(ctx, state, { startDelayMs, resetJitterMs: o.resetJitterMs });
      this.running.push(
        run.catch((err: unknown) => {
          this.counters.networkErrors++;
          console.error(`cliente ${state.index} encerrou com erro:`, err);
        }),
      );
    }
  }

  setWindowStart(startMs: number): void {
    this.recorder.setWindowStart(startMs);
  }

  stats(): ClientCounters {
    return { ...this.counters };
  }

  samples(): Float64Array {
    return this.recorder.snapshot();
  }

  /**
   * Chaos convergence: every expected (id, version) pair must be held by the client with exactly that version.
   * The expected list holds the tickets changed since the start of the scenario; older tickets may be outside
   * the snapshot window and are not compared.
   */
  verify(expected: ReadonlyArray<readonly [string, number]>): VerifyResult {
    let converged = 0;
    for (const s of this.states) {
      let ok = true;
      for (const [id, version] of expected) {
        if (s.versions.get(id) !== version) {
          ok = false;
          break;
        }
      }
      if (ok) converged++;
    }
    return { clients: this.states.length, converged, diverged: this.states.length - converged };
  }

  async stop(): Promise<void> {
    this.controller.abort();
    await Promise.allSettled(this.running);
    await this.dispatcher?.close().catch(() => undefined);
  }
}
