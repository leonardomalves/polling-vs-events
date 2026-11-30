/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        seed.test.ts
 * @description Seed plan determinism and transition validity.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { buildSeedPlan, mulberry32 } from '../../src/db/seed.js';
import { canTransition, isUuid, type Status } from '../../src/domain/ticket.js';

describe('seed plan', () => {
  it('is deterministic: the same seed yields the same 200 tickets', () => {
    const a = buildSeedPlan();
    const b = buildSeedPlan();
    expect(a).toHaveLength(200);
    expect(a).toEqual(b);
    expect(buildSeedPlan(200, 43)).not.toEqual(a);
  });

  it('uses unique UUIDs and valid transition paths', () => {
    const plan = buildSeedPlan();
    expect(new Set(plan.map((t) => t.id)).size).toBe(plan.length);
    for (const t of plan) {
      expect(isUuid(t.id)).toBe(true);
      let from: Status = 'open';
      for (const to of t.path) {
        expect(canTransition(from, to)).toBe(true);
        from = to;
      }
    }
  });

  it('mulberry32 is reproducible and in [0, 1)', () => {
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = r1();
      expect(v).toBe(r2());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
