/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        reduction.ts
 * @description Median, min/max, reduction percentage and the theoretical expectation (docs/03 section 9.3); pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export interface Spread {
  median: number;
  min: number;
  max: number;
}

/** Median of a non-empty list (mean of the two middle values for even length). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median: empty list');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Median, minimum and maximum of a non-empty list. */
export function spread(values: readonly number[]): Spread {
  if (values.length === 0) throw new RangeError('spread: empty list');
  return { median: median(values), min: Math.min(...values), max: Math.max(...values) };
}

/**
 * Reduction in percent: (1 - events / polling) * 100.
 * Returns null when the polling baseline is not positive (the ratio is undefined).
 */
export function reductionPercent(polling: number, events: number): number | null {
  if (!Number.isFinite(polling) || !Number.isFinite(events) || polling <= 0) return null;
  return (1 - events / polling) * 100;
}

/**
 * Theoretical reduction (C/T) / (C/T + W), in percent.
 * `clients` = C, `pollIntervalSeconds` = T, `writesPerSecond` = W. Printed only as context, never as a result.
 */
export function expectedReductionPercent(
  clients: number,
  pollIntervalSeconds: number,
  writesPerSecond: number,
): number {
  if (clients < 0 || pollIntervalSeconds <= 0 || writesPerSecond < 0) {
    throw new RangeError('expectedReductionPercent: invalid arguments');
  }
  const pollingRate = clients / pollIntervalSeconds;
  const total = pollingRate + writesPerSecond;
  if (total === 0) return 0;
  return (pollingRate / total) * 100;
}

export interface QueryRatePair {
  repeat: number;
  polling: number;
  events: number;
}

/**
 * Reduction summary: the median comes from the median queries/s of each mode (docs/03 9.3);
 * min and max come from the per-repeat ratios of repeats where both modes have a value.
 * Without any paired repeat, min and max equal the median. Null if either mode has no values.
 */
export function reductionSummary(
  pollingRates: readonly number[],
  eventsRates: readonly number[],
  pairs: readonly QueryRatePair[],
): Spread | null {
  if (pollingRates.length === 0 || eventsRates.length === 0) return null;
  const med = reductionPercent(median(pollingRates), median(eventsRates));
  if (med === null) return null;
  const ratios = pairs
    .map((p) => reductionPercent(p.polling, p.events))
    .filter((r): r is number => r !== null);
  if (ratios.length === 0) return { median: med, min: med, max: med };
  return { median: med, min: Math.min(...ratios, med), max: Math.max(...ratios, med) };
}
