/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sync-benchmark-reference.mjs
 * @description Distils results/example-report.json into the small versioned JSON that the benchmark reference card of /comparacao reads (medians per mode, parameters, hardware, date, commit, verdict).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const SOURCE = resolve(here, '../../../results/example-report.json');
export const TARGET = resolve(here, '../src/features/compare/benchmark-reference.json');

/** Median of a list of numbers; null for an empty list. */
export function median(values) {
  const sorted = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function modeStats(runs, mode) {
  const valid = runs.filter((run) => run.mode === mode && run.valid === true);
  const of = (pick) => median(valid.map(pick));
  return {
    validRuns: valid.length,
    queriesPerSecond: of((r) => r.db?.queriesPerSecond),
    readsPerSecond: of((r) => r.db?.readsPerSecond),
    writesPerSecond: of((r) => r.db?.writesPerSecond),
    dbCpuPercent: of((r) => r.db?.cpuPercentMean),
    apiCpuPercent: of((r) => r.api?.cpuPercentMean),
    deliveryP50Ms: of((r) => r.latencyMs?.p50),
    deliveryP95Ms: of((r) => r.latencyMs?.p95),
    writerP95Ms: of((r) => r.writer?.p95Ms),
  };
}

/** The reference card data, derived only from the report (nothing is typed by hand). */
export function buildReference(report) {
  const p = report.params ?? {};
  const hw = report.hardware ?? {};
  return {
    source: 'results/example-report.json',
    generatedAt: report.generatedAt ?? null,
    gitSha: report.gitSha ?? null,
    reductionPercent: report.summary?.reductionPercent?.median ?? null,
    expectedReductionPercent: report.summary?.expectedReductionPercent ?? null,
    verdicts: report.summary?.verdicts ?? {},
    params: {
      profile: p.BENCH_PROFILE ?? null,
      clients: p.CLIENTS ?? null,
      writesPerSecond: p.WRITES_PER_SECOND ?? null,
      pollIntervalMs: p.POLL_INTERVAL_MS ?? null,
      durationSeconds: p.DURATION_SECONDS ?? null,
      warmupSeconds: p.WARMUP_SECONDS_EFFECTIVE ?? p.WARMUP_SECONDS ?? null,
      repeats: p.BENCH_REPEATS ?? null,
    },
    hardware: {
      cpuModel: hw.cpuModel ?? null,
      cpuCount: hw.cpuCount ?? null,
      memGiB: hw.memGiB ?? null,
      os: hw.os ?? null,
      dockerVersion: hw.dockerVersion ?? null,
    },
    modes: {
      polling: modeStats(report.runs ?? [], 'polling'),
      events: modeStats(report.runs ?? [], 'events'),
    },
  };
}

function main() {
  const report = JSON.parse(readFileSync(SOURCE, 'utf8'));
  const text = `${JSON.stringify(buildReference(report), null, 2)}\n`;
  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, text);
  process.stdout.write(`wrote ${TARGET}\n`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
