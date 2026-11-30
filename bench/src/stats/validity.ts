/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        validity.ts
 * @description Run validity rules (RN-008) and verdicts for RNF-001..003 (docs/03 sections 9.4 and 9.5); pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const VALIDITY = {
  minConnectedRatio: 0.99,
  minEmittedRatio: 0.99,
  maxQueryDiscrepancy: 0.05,
  maxServerErrorRatio: 0.005,
  maxHarnessCpuRatio: 0.85,
} as const;

export interface ValidityInput {
  clientsTarget: number;
  clientsConnectedMin: number;
  writesPlanned: number;
  writesEmitted: number;
  /** Queries counted by pg_stat_statements (main source) and by `db_queries_total` (cross-check), both in the window. */
  dbQueriesPgStat: number;
  dbQueriesApiMetrics: number;
  harnessCalls: number;
  harnessServerErrors: number;
  /** Harness container CPU percent (100 = one core) during the window, or null when it could not be sampled. */
  harnessCpuPercent: number | null;
  /** CPU capacity of the harness container in cores, or null when unknown. */
  harnessCpuCapacityCores: number | null;
  latencySamples: number;
}

const pct = (r: number): string => `${(r * 100).toFixed(1)}%`;

/** Relative discrepancy of the cross-check against the main source: |api - pg| / pg (0 when both are 0). */
export function queryDiscrepancy(pg: number, api: number): number {
  if (pg === 0 && api === 0) return 0;
  if (pg === 0) return Number.POSITIVE_INFINITY;
  return Math.abs(api - pg) / pg;
}

/** Reasons that make a run INVALID (RN-008); an empty list means the run is valid. */
export function evaluateValidity(input: ValidityInput): string[] {
  const reasons: string[] = [];

  const connectedRatio =
    input.clientsTarget > 0 ? input.clientsConnectedMin / input.clientsTarget : 1;
  if (connectedRatio < VALIDITY.minConnectedRatio) {
    reasons.push(
      `clientes conectados no regime estável abaixo de 99%: mínimo ${input.clientsConnectedMin} de ${input.clientsTarget} (${pct(connectedRatio)})`,
    );
  }

  const emittedRatio = input.writesPlanned > 0 ? input.writesEmitted / input.writesPlanned : 0;
  if (input.writesPlanned <= 0) {
    reasons.push('nenhuma escrita planejada pelo k6 (resumo ausente ou vazio)');
  } else if (emittedRatio < VALIDITY.minEmittedRatio) {
    reasons.push(
      `escritas emitidas abaixo de 99% do planejado: ${input.writesEmitted} de ${input.writesPlanned} (${pct(emittedRatio)}); iterações descartadas pelo k6`,
    );
  }

  const discrepancy = queryDiscrepancy(input.dbQueriesPgStat, input.dbQueriesApiMetrics);
  if (discrepancy > VALIDITY.maxQueryDiscrepancy) {
    reasons.push(
      `contagens de queries divergem mais de 5%: pg_stat_statements=${input.dbQueriesPgStat}, db_queries_total=${input.dbQueriesApiMetrics} (${Number.isFinite(discrepancy) ? pct(discrepancy) : 'infinita'})`,
    );
  }

  const errorRatio = input.harnessCalls > 0 ? input.harnessServerErrors / input.harnessCalls : 0;
  if (errorRatio > VALIDITY.maxServerErrorRatio) {
    reasons.push(
      `respostas 5xx acima de 0,5% das chamadas do harness: ${input.harnessServerErrors} de ${input.harnessCalls} (${pct(errorRatio)})`,
    );
  }

  if (input.harnessCpuPercent !== null && input.harnessCpuCapacityCores !== null) {
    const capacity = input.harnessCpuCapacityCores * 100;
    const ratio = capacity > 0 ? input.harnessCpuPercent / capacity : 0;
    if (ratio > VALIDITY.maxHarnessCpuRatio) {
      reasons.push(
        `CPU do contêiner do harness acima de 85% da capacidade: ${input.harnessCpuPercent.toFixed(1)}% de ${capacity.toFixed(0)}% (${pct(ratio)})`,
      );
    }
  }

  if (input.latencySamples <= 0) {
    reasons.push('nenhuma amostra de latência coletada na janela de medição');
  }

  return reasons;
}

export type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

/** RNF-001: median reduction >= threshold. Null (no valid run in a mode) is INCONCLUSIVE. */
export function verdictReduction(reductionMedian: number | null, minReductionPct: number): Verdict {
  if (reductionMedian === null || !Number.isFinite(reductionMedian)) return 'INCONCLUSIVE';
  return reductionMedian >= minReductionPct ? 'PASS' : 'FAIL';
}

/** RNF-002: events-mode P95 delivery latency strictly below the threshold. Null (no valid events run) is INCONCLUSIVE. */
export function verdictLatency(eventsP95Ms: number | null, maxP95Ms: number): Verdict {
  if (eventsP95Ms === null || !Number.isFinite(eventsP95Ms)) return 'INCONCLUSIVE';
  return eventsP95Ms < maxP95Ms ? 'PASS' : 'FAIL';
}

/** RNF-003: every requested mode has at least one executed run (valid or not). */
export function verdictReproducibility(
  modes: readonly string[],
  executedModes: readonly string[],
): 'PASS' | 'FAIL' {
  if (modes.length === 0) return 'FAIL';
  return modes.every((m) => executedModes.includes(m)) ? 'PASS' : 'FAIL';
}
