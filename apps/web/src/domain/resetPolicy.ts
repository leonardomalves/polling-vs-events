/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        resetPolicy.ts
 * @description Reset jitter, the 3-resets-in-10-s throttle (docs/03 6.2, T-15) and retry backoff with jitter.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const RESET_LOOP_THRESHOLD = 3;
export const RESET_LOOP_WINDOW_MS = 10_000;
export const RESET_LOOP_PENALTY_MS = 1_000;

/** Uniform random delay in [0, maxMs). `random` returns a value in [0, 1). */
export function resetJitterMs(maxMs: number, random: () => number): number {
  if (maxMs <= 0) return 0;
  return Math.min(maxMs - 1, Math.floor(random() * maxMs));
}

export interface ResetThrottle {
  /**
   * Registers a reset received at `nowMs` and returns the extra wait (ms) to add to the jitter:
   * RESET_LOOP_PENALTY_MS once RESET_LOOP_THRESHOLD resets fall inside RESET_LOOP_WINDOW_MS, else 0.
   */
  record(nowMs: number): number;
}

export function createResetThrottle(): ResetThrottle {
  let times: number[] = [];
  return {
    record(nowMs: number): number {
      times = times.filter((t) => nowMs - t < RESET_LOOP_WINDOW_MS);
      times.push(nowMs);
      return times.length >= RESET_LOOP_THRESHOLD ? RESET_LOOP_PENALTY_MS : 0;
    },
  };
}

export const RETRY_BASE_MS = 1_000;
export const RETRY_MAX_MS = 30_000;

/**
 * Exponential backoff for failed snapshots or dropped streams: base * 2^attempt capped at RETRY_MAX_MS,
 * then "equal jitter" (half fixed, half random) so clients do not retry in lockstep.
 */
export function retryDelayMs(attempt: number, random: () => number): number {
  const exp = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, Math.min(attempt, 16)));
  const half = exp / 2;
  return Math.floor(half + random() * half);
}
