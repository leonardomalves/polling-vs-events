/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sync-benchmark-reference.d.mts
 * @description Type declarations of the benchmark reference sync script, so the drift test can import it.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export const SOURCE: string;
export const TARGET: string;
export function median(values: readonly (number | null | undefined)[]): number | null;
export interface ModeStats {
  validRuns: number;
  queriesPerSecond: number | null;
  readsPerSecond: number | null;
  writesPerSecond: number | null;
  dbCpuPercent: number | null;
  apiCpuPercent: number | null;
  deliveryP50Ms: number | null;
  deliveryP95Ms: number | null;
  writerP95Ms: number | null;
}
export interface BenchmarkReference {
  source: string;
  generatedAt: string | null;
  gitSha: string | null;
  reductionPercent: number | null;
  expectedReductionPercent: number | null;
  verdicts: Record<string, string>;
  params: {
    profile: string | null;
    clients: number | null;
    writesPerSecond: number | null;
    pollIntervalMs: number | null;
    durationSeconds: number | null;
    warmupSeconds: number | null;
    repeats: number | null;
  };
  hardware: {
    cpuModel: string | null;
    cpuCount: number | null;
    memGiB: number | null;
    os: string | null;
    dockerVersion: string | null;
  };
  modes: { polling: ModeStats; events: ModeStats };
}
export function buildReference(report: unknown): BenchmarkReference;
