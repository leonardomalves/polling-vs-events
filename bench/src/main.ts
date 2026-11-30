/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        main.ts
 * @description Benchmark entry point: config, preflight, benchmark or chaos scenario, report files and exit codes 0/2/3/4.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAOS_DEFAULTS, renderChaosReport, runChaosScenario } from './chaos.js';
import type { ChaosDeps, ChaosId, ChaosResult } from './chaos.js';
import { ConfigError, loadConfig } from './config.js';
import type { BenchConfig } from './config.js';
import { collectHardware, resolveGitSha } from './hardware.js';
import { startWriter } from './k6.js';
import { exitCodeFor, runBenchmark } from './orchestrator.js';
import type { OrchestratorDeps } from './orchestrator.js';
import { EXIT_PREREQUISITE, formatPreflight, realChecks, runPreflight } from './preflight.js';
import { renderReport } from './report/render.js';
import { assertReport } from './report/schema.js';
import { dbQueriesTotal, fetchMetrics } from './samplers/apiMetrics.js';
import { DockerClient } from './samplers/dockerStats.js';
import { PgAdmin } from './samplers/pgStats.js';
import { readTicketVersions, seedDatabase } from './seed.js';

const EXIT_OK = 0;
const EXIT_VERDICT = 3;
const EXIT_INTERNAL = 4;

const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

async function runBench(cfg: BenchConfig): Promise<number> {
  const admin = new PgAdmin(cfg.databaseUrl);
  const sampler = new PgAdmin(cfg.databaseUrl);
  const docker = new DockerClient(cfg.dockerSocket);
  const rawDir = path.join(cfg.outputDir, 'raw');
  try {
    await mkdir(rawDir, { recursive: true });
    await Promise.all([admin.connect(), sampler.connect()]);

    const deps: OrchestratorDeps = {
      seed: (count) => seedDatabase(admin, count),
      resetStatements: () => admin.resetStatements(),
      counters: () => admin.counters(),
      appConnections: () => sampler.appConnections(),
      apiQueriesTotal: () => dbQueriesTotal(cfg.apiUrl),
      containerStats: (name) => docker.stats(name),
      startWriter,
      writerSummaryPath: (mode, repeat) => path.join(rawDir, `k6-${mode}-${repeat}.json`),
      writerScriptPath: fileURLToPath(new URL('../k6/writer.js', import.meta.url)),
      harnessWorkers: cfg.sseHarnessWorkers,
      log,
    };

    const hardware = await collectHardware(docker);
    const gitSha = await resolveGitSha(process.env);
    log(
      `benchmark: modos ${cfg.modes.join(',')}, ${cfg.repeats} repetição(ões), ${cfg.clients} clientes, ` +
        `${cfg.writesPerSecond} escritas/s, janela de ${cfg.durationSeconds}s (perfil ${cfg.profile})`,
    );
    const report = await runBenchmark(
      cfg,
      deps,
      { gitSha, hardware, generatedAt: new Date().toISOString() },
      async (run) => {
        await writeFile(
          path.join(rawDir, `run-${run.mode}-${run.repeat}.json`),
          JSON.stringify(run, null, 2),
          'utf8',
        );
      },
    );
    assertReport(report);
    await writeFile(
      path.join(cfg.outputDir, 'report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
    await writeFile(path.join(cfg.outputDir, 'report.md'), renderReport(report), 'utf8');
    const v = report.summary.verdicts;
    log(
      `relatório gerado em ${path.join(cfg.outputDir, 'report.md')}: ` +
        `RNF-001 ${v['RNF-001']}, RNF-002 ${v['RNF-002']}, RNF-003 ${v['RNF-003']}`,
    );
    const code = exitCodeFor(report, cfg.enforce);
    if (code === EXIT_VERDICT) {
      console.error(
        'ERRO: BENCH_ENFORCE=true e algum veredito não é PASS (ver results/report.md).',
      );
    }
    return code;
  } finally {
    await Promise.allSettled([admin.close(), sampler.close(), docker.close()]);
  }
}

async function runChaos(cfg: BenchConfig): Promise<number> {
  const admin = new PgAdmin(cfg.databaseUrl);
  const docker = new DockerClient(cfg.dockerSocket);
  try {
    await admin.connect();
    const deps: ChaosDeps = {
      seed: (count) => seedDatabase(admin, count),
      currentCursor: async () => {
        const r = await admin.query<{ c: string }>(
          'SELECT COALESCE(MAX(change_seq), 0)::text AS c FROM tickets',
        );
        return Number(r.rows[0]?.c ?? 0);
      },
      ticketVersionsSince: async (cursor) => {
        const r = await admin.query<{ id: string; version: number }>(
          'SELECT id, version FROM tickets WHERE change_seq > $1',
          [cursor],
        );
        return r.rows.map((row) => [row.id, Number(row.version)] as [string, number]);
      },
      seededIds: async () => {
        const all = await readTicketVersions(admin);
        return all.map(([id]) => id);
      },
      stopContainer: (name) => docker.stop(name, 5),
      startContainer: (name) => docker.start(name),
      restartContainer: (name) => docker.restart(name, 5),
      fetchMetrics: () => fetchMetrics(cfg.apiUrl),
      log,
    };
    const env = {
      apiUrl: cfg.apiUrl,
      containers: {
        postgres: cfg.containerPostgres,
        api: cfg.containerApi,
        redis: cfg.containerRedis,
      },
      harnessWorkers: Math.min(cfg.sseHarnessWorkers, 2),
    };
    const settings = {
      ...CHAOS_DEFAULTS,
      resetJitterMs: cfg.resetJitterMs,
      seedTickets: cfg.seedTickets,
    };
    const results: ChaosResult[] = [];
    for (const id of ['CH-001', 'CH-002', 'CH-003'] as ChaosId[]) {
      log(`cenário ${id}`);
      const r = await runChaosScenario(id, env, deps, settings);
      results.push(r);
      log(`cenário ${id}: ${r.passed ? 'PASS' : 'FAIL'}`);
    }
    await mkdir(cfg.outputDir, { recursive: true });
    const generatedAt = new Date().toISOString();
    await writeFile(
      path.join(cfg.outputDir, 'chaos-report.json'),
      `${JSON.stringify({ generatedAt, settings, results }, null, 2)}\n`,
      'utf8',
    );
    await writeFile(
      path.join(cfg.outputDir, 'chaos-report.md'),
      renderChaosReport(results, generatedAt, settings),
      'utf8',
    );
    const failed = results.filter((r) => !r.passed);
    if (failed.length > 0) {
      console.error(`ERRO: cenários de caos reprovados: ${failed.map((f) => f.id).join(', ')}.`);
      return EXIT_VERDICT;
    }
    return EXIT_OK;
  } finally {
    await Promise.allSettled([admin.close(), docker.close()]);
  }
}

async function main(): Promise<number> {
  let cfg: BenchConfig;
  try {
    cfg = loadConfig(process.env, os.availableParallelism());
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`ERRO: ${err.message}`);
      return EXIT_PREREQUISITE;
    }
    throw err;
  }

  const problems = await runPreflight(cfg, realChecks(cfg), { needK6: cfg.scenario === 'bench' });
  if (problems.length > 0) {
    console.error(formatPreflight(problems));
    return EXIT_PREREQUISITE;
  }
  return cfg.scenario === 'chaos' ? runChaos(cfg) : runBench(cfg);
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`ERRO: falha interna do orquestrador: ${message}`);
    process.exit(EXIT_INTERNAL);
  },
);
