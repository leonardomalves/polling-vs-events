/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        summary.ts
 * @description Builds BenchReport.summary (reduction, expectation, verdicts) from the run list; pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { median, expectedReductionPercent, reductionSummary } from '../stats/reduction.js';
import type { QueryRatePair } from '../stats/reduction.js';
import { verdictLatency, verdictReduction, verdictReproducibility } from '../stats/validity.js';
import type { BenchReport, Mode, RunReport } from './schema.js';

export interface SummaryContext {
  modes: readonly Mode[];
  clients: number;
  pollIntervalMs: number;
  writesPerSecond: number;
  minReductionPercent: number;
  maxP95Ms: number;
}

export const validRuns = (runs: readonly RunReport[], mode: Mode): RunReport[] =>
  runs.filter((r) => r.mode === mode && r.valid);

/** Repeats where both modes have a valid run, as (polling, events) queries/s pairs. */
export function pairedRates(runs: readonly RunReport[]): QueryRatePair[] {
  const pairs: QueryRatePair[] = [];
  for (const p of validRuns(runs, 'polling')) {
    const e = validRuns(runs, 'events').find((x) => x.repeat === p.repeat);
    if (e) {
      pairs.push({
        repeat: p.repeat,
        polling: p.db.queriesPerSecond,
        events: e.db.queriesPerSecond,
      });
    }
  }
  return pairs.sort((a, b) => a.repeat - b.repeat);
}

export function buildSummary(
  runs: readonly RunReport[],
  ctx: SummaryContext,
): BenchReport['summary'] {
  const polling = validRuns(runs, 'polling').map((r) => r.db.queriesPerSecond);
  const events = validRuns(runs, 'events').map((r) => r.db.queriesPerSecond);
  const reduction = reductionSummary(polling, events, pairedRates(runs));

  const eventsP95 = validRuns(runs, 'events').map((r) => r.latencyMs.p95);
  const eventsP95Median = eventsP95.length > 0 ? median(eventsP95) : null;

  const executed = [...new Set(runs.map((r) => r.mode))];
  return {
    reductionPercent: reduction,
    expectedReductionPercent: expectedReductionPercent(
      ctx.clients,
      ctx.pollIntervalMs / 1000,
      ctx.writesPerSecond,
    ),
    verdicts: {
      'RNF-001': verdictReduction(reduction ? reduction.median : null, ctx.minReductionPercent),
      'RNF-002': verdictLatency(eventsP95Median, ctx.maxP95Ms),
      'RNF-003': verdictReproducibility(ctx.modes, executed),
    },
  };
}
