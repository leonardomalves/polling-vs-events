/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        factories.ts
 * @description Deterministic factories of runs and reports for the unit tests (structure only, not benchmark results).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { buildSummary } from '../../src/report/summary.js';
import type { BenchReport, Mode, RunReport } from '../../src/report/schema.js';

/** Test fixture values: arbitrary, chosen to exercise formulas; they are not measurements. */
export function makeRun(mode: Mode, repeat: number, over: Partial<RunReport> = {}): RunReport {
  const base: RunReport = {
    mode,
    repeat,
    valid: true,
    invalidReasons: [],
    window: { startedAt: '2026-01-01T00:00:00.000Z', seconds: 10 },
    db: {
      queriesPerSecond: mode === 'polling' ? 100 : 10,
      readsPerSecond: mode === 'polling' ? 90 : 2,
      writesPerSecond: 8,
      cpuPercentMean: 5,
      cpuPercentP95: 7,
      connectionsMean: 4,
      connectionsMax: 6,
    },
    api: { cpuPercentMean: 12, memMiBMax: 150, queriesPerSecondFromMetrics: 101 },
    redis: { cpuPercentMean: 1 },
    latencyMs: { p50: 5, p95: 20, p99: 40, samples: 1000 },
    writer: { planned: 100, emitted: 100, p95Ms: 12 },
    clients: { target: 100, connectedMin: 100 },
    initialLoad: { queries: 100 },
  };
  return { ...base, ...over };
}

export function makeReport(runs: RunReport[], over: Partial<BenchReport> = {}): BenchReport {
  const params = {
    BENCH_PROFILE: 'ci',
    CLIENTS: 100,
    WRITES_PER_SECOND: 5,
    POLL_INTERVAL_MS: 2000,
    DURATION_SECONDS: 20,
    WARMUP_SECONDS: 5,
    BENCH_REPEATS: 1,
    BENCH_MIN_REDUCTION_PCT: 85,
    BENCH_MAX_P95_MS: 500,
  };
  return {
    schemaVersion: 1,
    generatedAt: '2026-01-01T00:10:00.000Z',
    gitSha: 'abc1234',
    params,
    hardware: {
      cpuModel: 'Test CPU',
      cpuCount: 8,
      memGiB: 16,
      os: 'Test OS',
      dockerVersion: '99.0.0',
      dockerCpus: 8,
    },
    runs,
    summary: buildSummary(runs, {
      modes: ['polling', 'events'],
      clients: 100,
      pollIntervalMs: 2000,
      writesPerSecond: 5,
      minReductionPercent: 85,
      maxP95Ms: 500,
    }),
    ...over,
  };
}
