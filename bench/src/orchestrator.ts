/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        orchestrator.ts
 * @description Benchmark flow (docs/02 6.6, docs/03 6.4): seed, ramp, warmup, window, collection, validity, alternating repetitions, report.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { BenchConfig, BenchMode } from './config.js';
import { reportParams } from './config.js';
import { Harness } from './clients/harness.js';
import { sleep } from './http.js';
import type { StartWriter } from './k6.js';
import { buildSummary } from './report/summary.js';
import type { BenchReport, RunReport } from './report/schema.js';
import { ConnectionSampler, deltaCounters } from './samplers/pgStats.js';
import type { PgCounters } from './samplers/pgStats.js';
import { StatsSampler } from './samplers/dockerStats.js';
import type { StatsSample } from './samplers/dockerStats.js';
import { summarizeLatency } from './stats/percentile.js';
import { summarizeContainerWindow } from './stats/cpu.js';
import { evaluateValidity } from './stats/validity.js';

/** Everything the orchestrator needs from the outside world; tests pass fakes. */
export interface OrchestratorDeps {
  seed(count: number): Promise<void>;
  resetStatements(): Promise<void>;
  counters(): Promise<PgCounters>;
  appConnections(): Promise<number>;
  apiQueriesTotal(): Promise<number>;
  containerStats(name: string): Promise<StatsSample>;
  startWriter: StartWriter;
  /** Where the k6 summary of a run is written. */
  writerSummaryPath(mode: BenchMode, repeat: number): string;
  writerScriptPath: string;
  harnessWorkers: number;
  samplerIntervalMs?: number;
  /** Pause between repetitions so the API releases the previous run's connections. */
  settleMs?: number;
  log?: (line: string) => void;
}

const MIB = 1024 * 1024;

export async function runRepetition(
  cfg: BenchConfig,
  deps: OrchestratorDeps,
  mode: BenchMode,
  repeat: number,
): Promise<RunReport> {
  const log = deps.log ?? (() => undefined);
  const tag = `[${mode} #${repeat}]`;
  const names = [cfg.containerPostgres, cfg.containerApi, cfg.containerRedis, cfg.containerBench];

  log(`${tag} semeando ${cfg.seedTickets} tickets`);
  await deps.seed(cfg.seedTickets);
  await deps.resetStatements();
  const c0 = await deps.counters();

  const stats = new StatsSampler(
    { stats: deps.containerStats },
    names,
    deps.samplerIntervalMs ?? 1000,
  );
  const connections = new ConnectionSampler(
    { appConnections: deps.appConnections },
    deps.samplerIntervalMs ?? 1000,
  );
  const harness = new Harness({
    mode,
    apiUrl: cfg.apiUrl,
    clients: cfg.clients,
    workers: deps.harnessWorkers,
    rampSeconds: cfg.rampSecondsEffective,
    pollIntervalMs: cfg.pollIntervalMs,
    resetJitterMs: cfg.resetJitterMs,
    snapshotLimit: 100,
    seed: 42,
  });

  const totalSeconds = cfg.warmupSecondsEffective + cfg.durationSeconds;
  const summaryPath = deps.writerSummaryPath(mode, repeat);
  let writer: ReturnType<StartWriter> | null = null;
  let writerError = null as string | null;

  try {
    stats.start();
    connections.start();
    const rampStart = Date.now();
    log(`${tag} conectando ${cfg.clients} clientes (rampa de ${cfg.rampSecondsEffective}s)`);
    await harness.start();
    writer = deps.startWriter({
      scriptPath: deps.writerScriptPath,
      summaryPath,
      apiUrl: cfg.apiUrl,
      writesPerSecond: cfg.writesPerSecond,
      durationSeconds: totalSeconds,
      createPct: cfg.writeMixCreatePct,
    });
    const writerDone = writer.done.then(
      (s) => s,
      (err: unknown) => {
        writerError = err instanceof Error ? err.message : String(err);
        return null;
      },
    );

    // ramp: wait for the effective ramp, then for the clients to be connected (bounded by the warmup end)
    const warmupEnd = rampStart + cfg.warmupSecondsEffective * 1000;
    await sleep(Math.max(0, rampStart + cfg.rampSecondsEffective * 1000 - Date.now()));
    await harness.waitConnected(cfg.clients, Math.max(0, warmupEnd - Date.now() - 500));
    const c1 = await deps.counters();
    const initialLoad = deltaCounters(c0, c1).reads;

    log(`${tag} aquecimento até ${cfg.warmupSecondsEffective}s`);
    await sleep(Math.max(0, warmupEnd - Date.now()));

    // measurement window
    const windowStart = Date.now();
    await harness.setWindowStart(windowStart);
    const cA = await deps.counters();
    const apiA = await deps.apiQueriesTotal();
    const sA = await harness.stats();
    log(`${tag} medindo por ${cfg.durationSeconds}s`);

    let connectedMin = sA.connected;
    const windowEndPlanned = windowStart + cfg.durationSeconds * 1000;
    while (Date.now() < windowEndPlanned) {
      await sleep(Math.min(1000, Math.max(0, windowEndPlanned - Date.now())));
      const s = await harness.stats();
      connectedMin = Math.min(connectedMin, s.connected);
    }
    const windowEnd = Date.now();
    const cB = await deps.counters();
    const apiB = await deps.apiQueriesTotal();
    const sB = await harness.stats();
    connectedMin = Math.min(connectedMin, sB.connected);
    const seconds = (windowEnd - windowStart) / 1000;

    await Promise.all([stats.stop(), connections.stop()]);

    // collection: let the last writes reach polling clients before reading the samples
    const drainMs = (mode === 'polling' ? cfg.pollIntervalMs : 0) + 1000;
    const k6Summary = await writerDone;
    await sleep(drainMs);
    const samples = await harness.samples();

    const dbDelta = deltaCounters(cA, cB);
    const apiQueries = Math.max(0, apiB - apiA);
    const latency = summarizeLatency(samples);
    const conn = connections.summarize(windowStart, windowEnd);

    const summarize = (name: string): ReturnType<typeof summarizeContainerWindow> =>
      summarizeContainerWindow(stats.samplesOf(name), windowStart, windowEnd);
    const pgCpu = summarize(cfg.containerPostgres);
    const apiCpu = summarize(cfg.containerApi);
    const redisCpu = summarize(cfg.containerRedis);
    const benchCpu = summarize(cfg.containerBench);

    const reasons = evaluateValidity({
      clientsTarget: cfg.clients,
      clientsConnectedMin: connectedMin,
      writesPlanned: k6Summary?.planned ?? 0,
      writesEmitted: k6Summary?.emitted ?? 0,
      dbQueriesPgStat: dbDelta.total,
      dbQueriesApiMetrics: apiQueries,
      harnessCalls: Math.max(0, sB.calls - sA.calls),
      harnessServerErrors: Math.max(0, sB.serverErrors - sA.serverErrors),
      harnessCpuPercent: benchCpu ? benchCpu.cpuPercentMean : null,
      harnessCpuCapacityCores: benchCpu ? benchCpu.onlineCpus : null,
      latencySamples: latency.samples,
    });
    if (writerError) reasons.push(`k6 falhou: ${writerError}`);
    const missing = [
      [cfg.containerPostgres, pgCpu],
      [cfg.containerApi, apiCpu],
      [cfg.containerRedis, redisCpu],
    ].filter(([, s]) => s === null);
    for (const [name] of missing) {
      reasons.push(
        `sem amostras de CPU do contêiner ${String(name)} na janela (Docker Engine API)`,
      );
    }

    const report: RunReport = {
      mode,
      repeat,
      valid: reasons.length === 0,
      invalidReasons: reasons,
      window: { startedAt: new Date(windowStart).toISOString(), seconds },
      db: {
        queriesPerSecond: dbDelta.total / seconds,
        readsPerSecond: dbDelta.reads / seconds,
        writesPerSecond: dbDelta.writes / seconds,
        cpuPercentMean: pgCpu?.cpuPercentMean ?? 0,
        cpuPercentP95: pgCpu?.cpuPercentP95 ?? 0,
        connectionsMean: conn.mean,
        connectionsMax: conn.max,
      },
      api: {
        cpuPercentMean: apiCpu?.cpuPercentMean ?? 0,
        memMiBMax: (apiCpu?.memBytesMax ?? 0) / MIB,
        queriesPerSecondFromMetrics: apiQueries / seconds,
      },
      redis: { cpuPercentMean: redisCpu?.cpuPercentMean ?? 0 },
      latencyMs: latency,
      writer: {
        planned: k6Summary?.planned ?? 0,
        emitted: k6Summary?.emitted ?? 0,
        p95Ms: k6Summary?.p95Ms ?? 0,
      },
      clients: { target: cfg.clients, connectedMin },
      initialLoad: { queries: initialLoad },
    };
    log(
      `${tag} ${report.valid ? 'válida' : 'INVÁLIDA'}: ${report.db.queriesPerSecond.toFixed(1)} queries/s, ` +
        `P95 ${latency.p95.toFixed(1)} ms, ${latency.samples} amostras`,
    );
    if (!report.valid) for (const r of reasons) log(`${tag}   motivo: ${r}`);
    return report;
  } finally {
    writer?.kill();
    await Promise.allSettled([stats.stop(), connections.stop(), harness.stop()]);
  }
}

export interface RunMeta {
  gitSha: string;
  hardware: BenchReport['hardware'];
  generatedAt: string;
}

/** Alternating repetitions A,B,A,B,... over the configured modes, then the report object. */
export async function runBenchmark(
  cfg: BenchConfig,
  deps: OrchestratorDeps,
  meta: RunMeta,
  onRun?: (run: RunReport) => Promise<void> | void,
): Promise<BenchReport> {
  const runs: RunReport[] = [];
  for (let repeat = 1; repeat <= cfg.repeats; repeat++) {
    for (const mode of cfg.modes) {
      const run = await runRepetition(cfg, deps, mode, repeat);
      runs.push(run);
      await onRun?.(run);
      await sleep(deps.settleMs ?? 3000);
    }
  }
  return {
    schemaVersion: 1,
    generatedAt: meta.generatedAt,
    gitSha: meta.gitSha,
    params: reportParams(cfg),
    hardware: meta.hardware,
    runs,
    summary: buildSummary(runs, {
      modes: cfg.modes,
      clients: cfg.clients,
      pollIntervalMs: cfg.pollIntervalMs,
      writesPerSecond: cfg.writesPerSecond,
      minReductionPercent: cfg.minReductionPct,
      maxP95Ms: cfg.maxP95Ms,
    }),
  };
}

/** Exit code from the verdicts: 3 only when enforcing and some verdict of RNF-001/002/003 is not PASS. */
export function exitCodeFor(report: BenchReport, enforce: boolean): 0 | 3 {
  if (!enforce) return 0;
  const v = report.summary.verdicts;
  return v['RNF-001'] === 'PASS' && v['RNF-002'] === 'PASS' && v['RNF-003'] === 'PASS' ? 0 : 3;
}
