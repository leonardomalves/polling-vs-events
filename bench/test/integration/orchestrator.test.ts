/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        orchestrator.test.ts
 * @description Orchestrator flow against a simulated API with fake database counters, Docker stats and writer (LT-001, LT-006, LT-007).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import type { BenchConfig } from '../../src/config.js';
import { exitCodeFor, runBenchmark, runRepetition } from '../../src/orchestrator.js';
import type { OrchestratorDeps } from '../../src/orchestrator.js';
import { renderReport } from '../../src/report/render.js';
import { assertReport } from '../../src/report/schema.js';
import { sendJson } from '../../src/http.js';
import type { WriterHandle, WriterOptions, WriterSummary } from '../../src/k6.js';
import { FakeApi } from './fakeApi.js';

let api: FakeApi;
beforeEach(async () => {
  api = new FakeApi();
  await api.start();
});
afterEach(async () => {
  await api.stop();
});

function configFor(over: Partial<BenchConfig> = {}): BenchConfig {
  return {
    ...loadConfig({}, 8),
    apiUrl: api.url,
    clients: 20,
    writesPerSecond: 10,
    pollIntervalMs: 250,
    rampSeconds: 1,
    rampSecondsEffective: 0.5,
    warmupSeconds: 5,
    warmupSecondsEffective: 1.5,
    durationSeconds: 3,
    repeats: 1,
    seedTickets: 10,
    resetJitterMs: 50,
    containerBench: 'pve-bench',
    ...over,
  };
}

/** Fake writer: issues POSTs at the requested rate for the requested duration and returns a summary like k6. */
function fakeWriter(opts: WriterOptions): WriterHandle {
  let stop = false;
  const done = (async (): Promise<WriterSummary> => {
    const total = Math.round(opts.writesPerSecond * opts.durationSeconds);
    let emitted = 0;
    const started = Date.now();
    while (!stop && emitted < total) {
      await sendJson('POST', `${opts.apiUrl}/tickets`, { title: `w${emitted}` });
      emitted++;
      const wait = started + (emitted * 1000) / opts.writesPerSecond - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    return { emitted, dropped: total - emitted, planned: total, p95Ms: 3, errors: 0 };
  })();
  return { done, kill: () => void (stop = true) };
}

function depsFor(cfg: BenchConfig, over: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  const t0 = Date.now();
  const cpuNs = new Map<string, number>();
  return {
    seed: async (count) => {
      api.clear();
      for (let i = 0; i < count; i++) api.seedTicket(`seed ${i}`);
    },
    resetStatements: async () => undefined,
    counters: async () => ({ reads: api.reads, writes: api.writes }),
    appConnections: async () => api.sseOpen + 2,
    apiQueriesTotal: async () => api.reads + api.writes,
    containerStats: async (name) => {
      const now = Date.now();
      const next = (cpuNs.get(name) ?? 0) + (name === cfg.containerBench ? 0.1e9 : 0.2e9);
      cpuNs.set(name, next);
      return {
        atMs: now,
        totalUsageNs: next + (now - t0) * 1000,
        memBytes: 100 * 1024 * 1024,
        onlineCpus: 4,
      };
    },
    startWriter: fakeWriter,
    writerSummaryPath: () => 'unused',
    writerScriptPath: 'unused',
    harnessWorkers: 0,
    samplerIntervalMs: 200,
    settleMs: 100,
    ...over,
  };
}

describe('orchestrator against a simulated API', () => {
  it('a polling repetition is valid and counts reads, writes and latency', async () => {
    const cfg = configFor();
    const run = await runRepetition(cfg, depsFor(cfg), 'polling', 1);
    expect(run.invalidReasons).toEqual([]);
    expect(run.valid).toBe(true);
    // 20 clients polling every 250 ms: about 80 reads/s, plus 10 writes/s
    expect(run.db.readsPerSecond).toBeGreaterThan(40);
    expect(run.db.writesPerSecond).toBeGreaterThan(5);
    expect(run.latencyMs.samples).toBeGreaterThan(0);
    expect(run.clients.connectedMin).toBe(20);
    expect(run.writer.planned).toBe(run.writer.emitted);
    expect(run.initialLoad.queries).toBeGreaterThanOrEqual(20); // one snapshot per client
    expect(run.api.queriesPerSecondFromMetrics).toBeCloseTo(run.db.queriesPerSecond, -1);
    expect(run.window.seconds).toBeGreaterThanOrEqual(3);
  });

  it('an events repetition reads nothing in the window and delivers fast', async () => {
    const cfg = configFor();
    const run = await runRepetition(cfg, depsFor(cfg), 'events', 1);
    expect(run.invalidReasons).toEqual([]);
    expect(run.db.readsPerSecond).toBe(0);
    expect(run.latencyMs.p95).toBeLessThan(500);
    expect(run.latencyMs.samples).toBeGreaterThan(20 * 10);
  });

  it('LT-007: fewer than 99% of clients connected invalidates the run', async () => {
    api = new FakeApi({ maxSse: 15 });
    await api.start();
    const cfg = configFor();
    const run = await runRepetition(cfg, depsFor(cfg), 'events', 1);
    expect(run.valid).toBe(false);
    expect(run.invalidReasons.join(' ')).toContain('clientes conectados');
    expect(run.clients.connectedMin).toBeLessThan(20);
  });

  it('LT-006: diverging query counts invalidate the run', async () => {
    const cfg = configFor();
    const deps = depsFor(cfg, { apiQueriesTotal: async () => (api.reads + api.writes) * 2 });
    const run = await runRepetition(cfg, deps, 'polling', 1);
    expect(run.valid).toBe(false);
    expect(run.invalidReasons.join(' ')).toContain('divergem mais de 5%');
  });

  it('a failing writer invalidates the run and the reason carries the failure', async () => {
    const cfg = configFor();
    const deps = depsFor(cfg, {
      startWriter: () => ({
        done: Promise.reject(new Error('k6 não iniciou')),
        kill: () => undefined,
      }),
    });
    const run = await runRepetition(cfg, deps, 'polling', 1);
    expect(run.valid).toBe(false);
    expect(run.invalidReasons.join(' ')).toContain('k6 falhou: k6 não iniciou');
    expect(run.invalidReasons.join(' ')).toContain('nenhuma escrita planejada');
  });

  it('missing Docker samples invalidate the run naming the container', async () => {
    const cfg = configFor();
    const deps = depsFor(cfg, {
      containerStats: async (name) => {
        if (name === cfg.containerRedis) throw new Error('No such container');
        return { atMs: Date.now(), totalUsageNs: Date.now() * 1000, memBytes: 1, onlineCpus: 2 };
      },
    });
    const run = await runRepetition(cfg, deps, 'events', 1);
    expect(run.valid).toBe(false);
    expect(run.invalidReasons.join(' ')).toContain(cfg.containerRedis);
  });

  it('alternates modes A,B,A,B, builds a valid report and renders report.md', async () => {
    const cfg = configFor({ repeats: 2, minReductionPct: 50, maxP95Ms: 2000 });
    const order: string[] = [];
    const report = await runBenchmark(
      cfg,
      depsFor(cfg),
      {
        gitSha: 'test',
        generatedAt: '2026-01-01T00:00:00.000Z',
        hardware: {
          cpuModel: 'x',
          cpuCount: 1,
          memGiB: 1,
          os: 'o',
          dockerVersion: 'd',
          dockerCpus: null,
        },
      },
      (run) => void order.push(`${run.mode}${run.repeat}`),
    );
    expect(order).toEqual(['polling1', 'events1', 'polling2', 'events2']);
    expect(() => assertReport(report)).not.toThrow();
    expect(report.runs.every((r) => r.valid)).toBe(true);
    expect(report.summary.reductionPercent?.median).toBeGreaterThan(50);
    expect(report.summary.verdicts).toEqual({
      'RNF-001': 'PASS',
      'RNF-002': 'PASS',
      'RNF-003': 'PASS',
    });
    expect(report.params['CLIENTS']).toBe(20);
    expect(exitCodeFor(report, true)).toBe(0);
    const md = renderReport(report);
    expect(md).toContain('Eventos (Redis Pub/Sub + SSE)');
    expect(md).toContain('| `CLIENTS` | 20 |');
  }, 60_000);

  it('exit code 3 only when enforcing and a verdict is not PASS', async () => {
    const cfg = configFor({ minReductionPct: 100, modes: ['polling'] });
    const report = await runBenchmark(cfg, depsFor(cfg), {
      gitSha: 'test',
      generatedAt: '2026-01-01T00:00:00.000Z',
      hardware: {
        cpuModel: 'x',
        cpuCount: 1,
        memGiB: 1,
        os: 'o',
        dockerVersion: 'd',
        dockerCpus: null,
      },
    });
    expect(report.summary.verdicts['RNF-001']).toBe('INCONCLUSIVE');
    expect(exitCodeFor(report, true)).toBe(3);
    expect(exitCodeFor(report, false)).toBe(0);
  });
});
