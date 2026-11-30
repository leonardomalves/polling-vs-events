/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        apiMetrics.ts
 * @description Reads Prometheus text from the API /metrics endpoint: db_queries_total (cross-check) and gauges used by the chaos scenarios.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { getText, trimBase } from '../http.js';

export interface MetricLine {
  name: string;
  labels: Record<string, string>;
  value: number;
}

/** Parses the Prometheus exposition text format (samples only; comments and blank lines are skipped). */
export function parsePrometheus(text: string): MetricLine[] {
  const out: MetricLine[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+(\S+)(?:\s+\d+)?$/.exec(line);
    if (!m) continue;
    const value = m[3] === '+Inf' ? Number.POSITIVE_INFINITY : Number(m[3]);
    if (Number.isNaN(value)) continue;
    const labels: Record<string, string> = {};
    if (m[2]) {
      const re = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g;
      let lm: RegExpExecArray | null;
      while ((lm = re.exec(m[2])) !== null)
        labels[lm[1] as string] = (lm[2] as string).replace(/\\(.)/g, '$1');
    }
    out.push({ name: m[1] as string, labels, value });
  }
  return out;
}

/** Sum of a metric over all label sets matching `labelFilter`; null when the metric is absent. */
export function sumMetric(
  lines: readonly MetricLine[],
  name: string,
  labelFilter: Record<string, string> = {},
): number | null {
  let found = false;
  let sum = 0;
  for (const l of lines) {
    if (l.name !== name) continue;
    if (Object.entries(labelFilter).some(([k, v]) => l.labels[k] !== v)) continue;
    found = true;
    sum += l.value;
  }
  return found ? sum : null;
}

export async function fetchMetrics(apiUrl: string): Promise<MetricLine[]> {
  const { status, body } = await getText(`${trimBase(apiUrl)}/metrics`, { timeoutMs: 5000 });
  if (status !== 200) throw new Error(`GET /metrics respondeu ${status}`);
  return parsePrometheus(body);
}

/** Current total of `db_queries_total` (reads plus writes). Throws when the metric is missing. */
export async function dbQueriesTotal(apiUrl: string): Promise<number> {
  const lines = await fetchMetrics(apiUrl);
  const total = sumMetric(lines, 'db_queries_total');
  if (total === null) throw new Error('a API não expõe db_queries_total em /metrics');
  return total;
}
