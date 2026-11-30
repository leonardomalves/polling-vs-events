/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        replayBuffer.test.ts
 * @description UT-001..UT-006 and PT-002: ReplayBuffer ordering, eviction, floor, replay and property invariants.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ReplayBuffer } from '../../src/domain/replayBuffer.js';
import { FakeClock } from '../fixtures/clock.js';
import { makeEvent } from '../fixtures/factories.js';

const cfg = { windowMs: 60_000, maxEvents: 50, overlap: 5 };

function make(over: Partial<typeof cfg> = {}, floor = 0, clock = new FakeClock(0)) {
  return { clock, buf: new ReplayBuffer({ ...cfg, ...over }, clock.now, floor) };
}

function ids(r: ReturnType<ReplayBuffer['since']>): number[] {
  if (r.kind !== 'replay') throw new Error('expected replay');
  return r.events.map((e) => e.id);
}

describe('ReplayBuffer', () => {
  it('UT-001: push keeps events ordered by id and ignores duplicates', () => {
    const { buf } = make({ overlap: 0 });
    for (const id of [3, 1, 2, 2, 5, 4, 1]) buf.push(makeEvent(id));
    expect(buf.size).toBe(5);
    expect(ids(buf.since(0))).toEqual([1, 2, 3, 4, 5]);
  });

  it('UT-001: an event at or below the floor is ignored', () => {
    const { buf } = make({}, 10);
    buf.push(makeEvent(10));
    buf.push(makeEvent(9));
    buf.push(makeEvent(11));
    expect(ids(buf.since(10))).toEqual([11]);
  });

  it('UT-002: eviction by window raises the floor to the evicted id', () => {
    const { buf, clock } = make({ overlap: 0 });
    buf.push(makeEvent(1, { emittedAt: 0 }));
    buf.push(makeEvent(2, { emittedAt: 1_000 }));
    buf.push(makeEvent(3, { emittedAt: 50_000 }));
    clock.advance(61_000); // cutoff = 1000: only event 1 is older than the cutoff
    expect(buf.since(1).kind).toBe('replay');
    expect(buf.coverageFloorId).toBe(1);
    expect(ids(buf.since(1))).toEqual([2, 3]);
    clock.advance(60_000); // everything expired
    const r = buf.since(0);
    expect(r).toEqual({ kind: 'reset', reason: 'below_coverage_floor', cursor: 3 });
    expect(buf.size).toBe(0);
  });

  it('UT-003: eviction by maxEvents raises the floor', () => {
    const { buf } = make({ maxEvents: 3, overlap: 0 });
    for (let id = 1; id <= 5; id++) buf.push(makeEvent(id));
    expect(buf.size).toBe(3);
    expect(buf.coverageFloorId).toBe(2);
    expect(ids(buf.since(2))).toEqual([3, 4, 5]);
  });

  it('UT-004: since(lastId >= floor) returns ids > lastId - overlap, ascending', () => {
    const { buf } = make({ overlap: 3 });
    for (let id = 1; id <= 20; id++) buf.push(makeEvent(id));
    expect(ids(buf.since(15))).toEqual([13, 14, 15, 16, 17, 18, 19, 20]);
    expect(ids(buf.since(20))).toEqual([18, 19, 20]);
    expect(ids(buf.since(100))).toEqual([]);
  });

  it('UT-004: a cursor equal to the floor is covered', () => {
    const { buf } = make({ overlap: 0 }, 7);
    buf.push(makeEvent(8));
    expect(ids(buf.since(7))).toEqual([8]);
  });

  it('UT-005: since(lastId < floor) returns reset carrying the floor', () => {
    const { buf } = make({}, 100);
    expect(buf.since(99)).toEqual({ kind: 'reset', reason: 'below_coverage_floor', cursor: 100 });
    expect(buf.since(0).kind).toBe('reset');
  });

  it('UT-006: raiseFloor drops events <= floor and never lowers the floor', () => {
    const { buf } = make({ overlap: 0 });
    for (let id = 1; id <= 6; id++) buf.push(makeEvent(id));
    buf.raiseFloor(4);
    expect(buf.coverageFloorId).toBe(4);
    expect(buf.size).toBe(2);
    buf.raiseFloor(2);
    expect(buf.coverageFloorId).toBe(4);
    buf.raiseFloor(100);
    expect(buf.size).toBe(0);
    expect(buf.coverageFloorId).toBe(100);
  });

  it('PT-002: replay holds everything after the cursor inside coverage, ordered and unique', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 500 }), { maxLength: 200 }),
        fc.integer({ min: 0, max: 500 }),
        (arrivals, lastId) => {
          const { buf } = make({ windowMs: 60_000, maxEvents: 50, overlap: 5 });
          arrivals.forEach((id) => buf.push(makeEvent(id)));
          const r = buf.since(lastId);
          if (r.kind === 'reset') return lastId < buf.coverageFloorId;
          const got = r.events.map((e) => e.id);
          const sorted = [...got].sort((a, b) => a - b);
          const unique = new Set(got).size === got.length;
          const floor = buf.coverageFloorId;
          const complete = [...new Set(arrivals)]
            .filter((id) => id > Math.max(floor, lastId))
            .every((id) => got.includes(id));
          return JSON.stringify(got) === JSON.stringify(sorted) && unique && complete;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('PT-002: the floor never decreases whatever the interleaving of push and raiseFloor', () => {
    const op = fc.oneof(
      fc.record({ kind: fc.constant('push' as const), id: fc.integer({ min: 1, max: 300 }) }),
      fc.record({ kind: fc.constant('raise' as const), id: fc.integer({ min: 0, max: 300 }) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 150 }), (ops) => {
        const { buf } = make({ maxEvents: 20 });
        let last = buf.coverageFloorId;
        for (const o of ops) {
          if (o.kind === 'push') buf.push(makeEvent(o.id));
          else buf.raiseFloor(o.id);
          if (buf.coverageFloorId < last) return false;
          last = buf.coverageFloorId;
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });
});
