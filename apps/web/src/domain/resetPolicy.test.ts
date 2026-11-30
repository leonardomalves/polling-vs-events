/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        resetPolicy.test.ts
 * @description Reset jitter bounds, the 3-resets-in-10-s throttle and retry backoff bounds.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RETRY_MAX_MS, createResetThrottle, resetJitterMs, retryDelayMs } from './resetPolicy';

describe('resetJitterMs', () => {
  it('is 0 when the maximum is 0', () => {
    expect(resetJitterMs(0, () => 0.9)).toBe(0);
  });

  it('stays inside [0, max) for any random value', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30000 }),
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        (max, r) => {
          const v = resetJitterMs(max, () => r);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(max);
        },
      ),
    );
  });

  it('maps the random value linearly', () => {
    expect(resetJitterMs(2000, () => 0.5)).toBe(1000);
  });
});

describe('createResetThrottle', () => {
  it('adds no penalty for the first two resets in 10 s', () => {
    const t = createResetThrottle();
    expect(t.record(0)).toBe(0);
    expect(t.record(1000)).toBe(0);
  });

  it('adds 1 s from the third reset inside 10 s', () => {
    const t = createResetThrottle();
    t.record(0);
    t.record(3000);
    expect(t.record(9999)).toBe(1000);
    expect(t.record(10_500)).toBe(1000);
  });

  it('forgets resets older than 10 s', () => {
    const t = createResetThrottle();
    t.record(0);
    t.record(1000);
    expect(t.record(10_000)).toBe(0); // the one at 0 is exactly 10 s old and expires
    expect(t.record(30_000)).toBe(0);
  });
});

describe('retryDelayMs', () => {
  it('grows with the attempt and is capped', () => {
    const noJitter = () => 0;
    expect(retryDelayMs(0, noJitter)).toBe(500);
    expect(retryDelayMs(1, noJitter)).toBe(1000);
    expect(retryDelayMs(10, noJitter)).toBe(RETRY_MAX_MS / 2);
  });

  it('stays within [exp/2, exp] and never above the cap', () => {
    fc.assert(
      fc.property(fc.nat(100), fc.double({ min: 0, max: 0.999999, noNaN: true }), (attempt, r) => {
        const v = retryDelayMs(attempt, () => r);
        expect(v).toBeGreaterThanOrEqual(500);
        expect(v).toBeLessThanOrEqual(RETRY_MAX_MS);
      }),
    );
  });

  it('treats a negative attempt as the first one', () => {
    expect(retryDelayMs(-3, () => 0)).toBe(500);
  });
});
