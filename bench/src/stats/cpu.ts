/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        cpu.ts
 * @description Container CPU and memory math from Docker Engine stats samples (docs/03 section 9.2); pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export interface CpuSample {
  /** Sample instant, epoch milliseconds (taken from the stats `read` field). */
  atMs: number;
  /** `cpu_stats.cpu_usage.total_usage` in nanoseconds. */
  totalUsageNs: number;
}

/** CPU percent between two samples: delta usage (ns) / delta time (ns) * 100; 100% = one core. Null if not computable. */
export function cpuPercentBetween(prev: CpuSample, cur: CpuSample): number | null {
  const dtNs = (cur.atMs - prev.atMs) * 1e6;
  if (!(dtNs > 0)) return null;
  const dUsage = cur.totalUsageNs - prev.totalUsageNs;
  if (dUsage < 0) return null; // counter reset (container restarted)
  return (dUsage / dtNs) * 100;
}

/** Per-interval CPU percentages for consecutive samples, ignoring intervals that are not computable. */
export function cpuSeries(samples: readonly CpuSample[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const v = cpuPercentBetween(samples[i - 1] as CpuSample, samples[i] as CpuSample);
    if (v !== null) out.push(v);
  }
  return out;
}

export interface DockerMemoryStats {
  usage?: number;
  stats?: Record<string, number | undefined>;
}

/**
 * Memory in use without reclaimable file cache: `usage` minus `inactive_file` (cgroup v2) or
 * `total_inactive_file` / `cache` (cgroup v1). Never negative.
 */
export function memoryUsageBytes(mem: DockerMemoryStats): number {
  const usage = mem.usage ?? 0;
  const s = mem.stats ?? {};
  const cache = s['inactive_file'] ?? s['total_inactive_file'] ?? s['cache'] ?? 0;
  return Math.max(0, usage - cache);
}

export interface WindowSample extends CpuSample {
  memBytes: number;
  onlineCpus?: number;
}

export interface ContainerWindowSummary {
  cpuPercentMean: number;
  cpuPercentP95: number;
  memBytesMax: number;
  intervals: number;
  onlineCpus: number | null;
}

/**
 * Summarizes the samples whose instant lies within [startMs, endMs]. The mean is total usage over total time
 * between the first and the last sample in the window; P95 is over the per-interval series (nearest rank).
 * Returns null when fewer than two samples fall in the window.
 */
export function summarizeContainerWindow(
  samples: readonly WindowSample[],
  startMs: number,
  endMs: number,
): ContainerWindowSummary | null {
  const inside = samples.filter((s) => s.atMs >= startMs && s.atMs <= endMs);
  if (inside.length < 2) return null;
  const first = inside[0] as WindowSample;
  const last = inside[inside.length - 1] as WindowSample;
  const mean = cpuPercentBetween(first, last);
  if (mean === null) return null;
  const series = cpuSeries(inside).sort((a, b) => a - b);
  const rank = Math.max(0, Math.ceil(0.95 * series.length) - 1);
  return {
    cpuPercentMean: mean,
    cpuPercentP95: series.length > 0 ? (series[rank] as number) : mean,
    memBytesMax: Math.max(...inside.map((s) => s.memBytes)),
    intervals: series.length,
    onlineCpus: last.onlineCpus ?? null,
  };
}
