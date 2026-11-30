/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        validity.test.ts
 * @description UT-061 and LT-007: RN-008 validity rules and the verdicts of RNF-001 to RNF-003.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  evaluateValidity,
  queryDiscrepancy,
  verdictLatency,
  verdictReduction,
  verdictReproducibility,
} from '../../src/stats/validity.js';
import type { ValidityInput } from '../../src/stats/validity.js';

const good: ValidityInput = {
  clientsTarget: 1000,
  clientsConnectedMin: 1000,
  writesPlanned: 1000,
  writesEmitted: 1000,
  dbQueriesPgStat: 10_000,
  dbQueriesApiMetrics: 10_100,
  harnessCalls: 100_000,
  harnessServerErrors: 0,
  harnessCpuPercent: 100,
  harnessCpuCapacityCores: 8,
  latencySamples: 500,
};

describe('UT-061 validity (RN-008)', () => {
  it('a healthy run has no reasons', () => {
    expect(evaluateValidity(good)).toEqual([]);
  });

  it('connected clients: exactly 99% is valid, below is invalid (LT-007)', () => {
    expect(evaluateValidity({ ...good, clientsConnectedMin: 990 })).toEqual([]);
    const r = evaluateValidity({ ...good, clientsConnectedMin: 989 });
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('clientes conectados');
    expect(r[0]).toContain('989 de 1000');
  });

  it('emitted writes below 99% of planned are invalid; no plan is invalid', () => {
    expect(evaluateValidity({ ...good, writesEmitted: 990 })).toEqual([]);
    expect(evaluateValidity({ ...good, writesEmitted: 989 })[0]).toContain('escritas emitidas');
    expect(evaluateValidity({ ...good, writesPlanned: 0, writesEmitted: 0 })[0]).toContain(
      'nenhuma escrita planejada',
    );
  });

  it('query discrepancy above 5% is invalid, exactly 5% is valid', () => {
    expect(evaluateValidity({ ...good, dbQueriesApiMetrics: 10_500 })).toEqual([]);
    expect(evaluateValidity({ ...good, dbQueriesApiMetrics: 10_501 })[0]).toContain(
      'divergem mais de 5%',
    );
    expect(evaluateValidity({ ...good, dbQueriesPgStat: 0, dbQueriesApiMetrics: 5 })[0]).toContain(
      'infinita',
    );
    expect(evaluateValidity({ ...good, dbQueriesPgStat: 0, dbQueriesApiMetrics: 0 })).toEqual([]);
  });

  it('5xx above 0.5% of the calls is invalid', () => {
    expect(evaluateValidity({ ...good, harnessServerErrors: 500 })).toEqual([]);
    expect(evaluateValidity({ ...good, harnessServerErrors: 501 })[0]).toContain('5xx');
    expect(evaluateValidity({ ...good, harnessCalls: 0, harnessServerErrors: 0 })).toEqual([]);
  });

  it('harness CPU above 85% of capacity is invalid; unknown CPU is not judged', () => {
    expect(evaluateValidity({ ...good, harnessCpuPercent: 680 })).toEqual([]);
    expect(evaluateValidity({ ...good, harnessCpuPercent: 681 })[0]).toContain('85%');
    expect(evaluateValidity({ ...good, harnessCpuPercent: null })).toEqual([]);
    expect(
      evaluateValidity({ ...good, harnessCpuCapacityCores: null, harnessCpuPercent: 9999 }),
    ).toEqual([]);
    expect(
      evaluateValidity({ ...good, harnessCpuCapacityCores: 0, harnessCpuPercent: 50 }),
    ).toEqual([]);
  });

  it('no latency samples is invalid', () => {
    expect(evaluateValidity({ ...good, latencySamples: 0 })[0]).toContain('amostra de latência');
  });

  it('several problems produce several reasons', () => {
    const r = evaluateValidity({
      ...good,
      clientsConnectedMin: 0,
      harnessServerErrors: 50_000,
      latencySamples: 0,
    });
    expect(r.length).toBe(3);
  });

  it('zero target clients counts as connected', () => {
    expect(evaluateValidity({ ...good, clientsTarget: 0, clientsConnectedMin: 0 })).toEqual([]);
  });

  it('PT: equal counts never diverge', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1e9 }), (n) => queryDiscrepancy(n, n) === 0));
  });
});

describe('UT-061 verdicts', () => {
  it('RNF-001: PASS at or above the threshold, FAIL below, INCONCLUSIVE without data', () => {
    expect(verdictReduction(90, 90)).toBe('PASS');
    expect(verdictReduction(89.99, 90)).toBe('FAIL');
    expect(verdictReduction(null, 90)).toBe('INCONCLUSIVE');
    expect(verdictReduction(Number.NaN, 90)).toBe('INCONCLUSIVE');
  });
  it('RNF-002: strictly below the threshold passes', () => {
    expect(verdictLatency(199, 200)).toBe('PASS');
    expect(verdictLatency(200, 200)).toBe('FAIL');
    expect(verdictLatency(null, 200)).toBe('INCONCLUSIVE');
    expect(verdictLatency(Number.POSITIVE_INFINITY, 200)).toBe('INCONCLUSIVE');
  });
  it('RNF-003: every requested mode must have been executed', () => {
    expect(verdictReproducibility(['polling', 'events'], ['events', 'polling'])).toBe('PASS');
    expect(verdictReproducibility(['polling', 'events'], ['polling'])).toBe('FAIL');
    expect(verdictReproducibility([], ['polling'])).toBe('FAIL');
  });
});
