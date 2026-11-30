/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        k6.ts
 * @description Starts k6 (writer script) as a child process with environment variables and reads its --summary-export JSON.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';

export interface WriterSummary {
  /** Iterations executed (writes emitted). */
  emitted: number;
  /** Iterations the executor wanted to start but could not (k6 `dropped_iterations`). */
  dropped: number;
  /** emitted + dropped. */
  planned: number;
  /** P95 of the write request duration (POST and PATCH together), milliseconds. */
  p95Ms: number;
  /** Failed checks (unexpected status). */
  errors: number;
}

export interface WriterOptions {
  bin?: string;
  scriptPath: string;
  summaryPath: string;
  apiUrl: string;
  writesPerSecond: number;
  /** Total seconds the writer runs (ramp + warmup + measurement window). */
  durationSeconds: number;
  createPct: number;
}

type Json = Record<string, unknown>;

function metricValue(metric: unknown, key: string): number | undefined {
  if (typeof metric !== 'object' || metric === null) return undefined;
  const m = metric as Json;
  const values = m['values'];
  const direct = m[key];
  if (typeof direct === 'number') return direct;
  if (typeof values === 'object' && values !== null) {
    const v = (values as Json)[key];
    if (typeof v === 'number') return v;
  }
  return undefined;
}

/** Extracts the writer figures from a k6 `--summary-export` document (both the flat and the `values` layouts). */
export function parseWriterSummary(doc: unknown): WriterSummary {
  const metrics = (
    typeof doc === 'object' && doc !== null ? (doc as Json)['metrics'] : undefined
  ) as Json | undefined;
  if (!metrics) throw new Error('resumo do k6 sem o campo "metrics"');
  const emitted = metricValue(metrics['iterations'], 'count') ?? 0;
  const dropped = metricValue(metrics['dropped_iterations'], 'count') ?? 0;
  const p95Ms = metricValue(metrics['write_duration'], 'p(95)') ?? 0;
  const errors = metricValue(metrics['write_errors'], 'count') ?? 0;
  return { emitted, dropped, planned: emitted + dropped, p95Ms, errors };
}

export interface WriterHandle {
  /** Resolves with the summary when k6 exits; rejects if it fails to start or exits abnormally without a summary. */
  done: Promise<WriterSummary>;
  kill(): void;
}

export type StartWriter = (opts: WriterOptions) => WriterHandle;

export function startWriter(opts: WriterOptions): WriterHandle {
  const args = [
    'run',
    '--quiet',
    '--no-color',
    '--summary-export',
    opts.summaryPath,
    opts.scriptPath,
  ];
  const child: ChildProcess = spawn(opts.bin ?? 'k6', args, {
    env: {
      ...process.env,
      API_URL: opts.apiUrl,
      WRITES_PER_SECOND: String(opts.writesPerSecond),
      DURATION_SECONDS: String(Math.ceil(opts.durationSeconds)),
      WRITE_MIX_CREATE_PCT: String(opts.createPct),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tail = '';
  const keep = (b: Buffer): void => {
    tail = (tail + b.toString('utf8')).slice(-4000);
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);

  const done = new Promise<WriterSummary>((resolve, reject) => {
    child.on('error', (err) => reject(new Error(`não foi possível iniciar o k6 (${err.message})`)));
    child.on('close', (code) => {
      readFile(opts.summaryPath, 'utf8')
        .then((text) => resolve(parseWriterSummary(JSON.parse(text))))
        .catch(() =>
          reject(new Error(`k6 terminou com código ${code} sem resumo legível. Saída:\n${tail}`)),
        );
    });
  });
  return { done, kill: () => void child.kill('SIGTERM') };
}
