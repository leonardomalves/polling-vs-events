/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        demoLoad.test.ts
 * @description Demo load planner (UT-091 to UT-097): ceilings on rate, duration and requests in flight, the 70/30 mix with a fixed seed, PATCH only on tickets of the run, the three-error stop and the summary text.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  INTENSITIES,
  MAX_CONSECUTIVE_ERRORS,
  MAX_DURATION_MS,
  MAX_IN_FLIGHT,
  MAX_CUSTOM_RATE,
  MAX_TOTAL_WRITES,
  LIMIT_HINT,
  formatRate,
  summaryLine,
  HINT_AFTER_MS,
  MIN_CUSTOM_RATE,
  parseCustomRate,
  createDemoLoad,
  describeSummary,
  effectiveDuration,
  effectiveRate,
  formatRemaining,
  type DemoWrite,
} from './demoLoad';

/** Small deterministic generator (mulberry32), so the mix is reproducible. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clock(start = 1_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

/** Runs a whole load, answering every write with success; returns what was issued. */
function drain(perSecond: number, random = seeded(7), durationMs?: number): DemoWrite[] {
  const c = clock();
  const load = createDemoLoad({
    perSecond,
    now: c.now,
    random,
    ...(durationMs === undefined ? {} : { durationMs }),
  });
  const all: DemoWrite[] = [];
  let n = 0;
  while (load.isRunning() && n++ < 100_000) {
    for (const w of load.next(0)) {
      all.push(w);
      load.report(w, w.kind === 'post' ? { ok: true, id: `id-${w.seq}` } : { ok: true });
    }
    c.advance(50);
  }
  return all;
}

describe('ceilings (UT-091)', () => {
  it('exposes the fixed limits', () => {
    expect(MAX_CUSTOM_RATE).toBe(2500);
    expect(MAX_TOTAL_WRITES).toBe(100_000);
    expect(MAX_IN_FLIGHT).toBe(64);
    expect(MIN_CUSTOM_RATE).toBe(1);
    expect(MAX_DURATION_MS).toBe(60_000);
    expect(MAX_CONSECUTIVE_ERRORS).toBe(3);
    expect(INTENSITIES.map((i) => i.perSecond)).toEqual([2, 5, 15]);
    expect(Math.max(...INTENSITIES.map((i) => i.perSecond))).toBeLessThanOrEqual(MAX_CUSTOM_RATE);
  });

  it('clamps the rate and the duration', () => {
    expect(effectiveRate(100_000)).toBe(2500);
    expect(effectiveRate(2500)).toBe(2500);
    expect(effectiveRate(1000)).toBe(1000);
    expect(effectiveRate(20)).toBe(20);
    expect(effectiveRate(5)).toBe(5);
    expect(effectiveRate(-1)).toBe(0);
    expect(effectiveRate(Number.NaN)).toBe(0);
    expect(effectiveDuration(10 * 60_000)).toBe(60_000);
    expect(effectiveDuration(5000)).toBe(5000);
    expect(effectiveDuration(undefined)).toBe(60_000);
    expect(effectiveDuration(0)).toBe(60_000);
  });

  it('never issues more than the ceiling per second nor runs past 60 s, even if asked for more', () => {
    const writes = drain(100_000, seeded(1), 10 * 60_000);
    // 60 s at 2,500/s would be 150,000: the safety ceiling of writes per run ends it first at the latest
    expect(writes.length).toBeLessThanOrEqual(Math.min(MAX_TOTAL_WRITES, 2500 * 60 + 1));
    expect(writes.length).toBeGreaterThan(50_000);
  });

  it('paces by the clock: 5/s over 10 s issues about 50', () => {
    const writes = drain(5, seeded(3), 10_000);
    expect(writes.length).toBeGreaterThanOrEqual(50);
    expect(writes.length).toBeLessThanOrEqual(51);
  });

  it.each([2, 5, 15, 20, 100])(
    'property: at %i/s the total never exceeds rate x elapsed time (plus the first)',
    (rate) => {
      fc.assert(
        fc.property(
          fc.array(fc.integer({ min: 1, max: 700 }), { minLength: 5, maxLength: 80 }),
          (steps) => {
            const c = clock();
            const t0 = c.now();
            const load = createDemoLoad({ perSecond: rate, now: c.now, random: seeded(2) });
            let count = 0;
            for (const step of steps) {
              for (const w of load.next(0)) {
                count += 1;
                load.report(w, { ok: true, id: String(w.seq) });
              }
              expect(count).toBeLessThanOrEqual((rate * (c.now() - t0)) / 1000 + 1);
              c.advance(step);
            }
          },
        ),
      );
    },
  );

  it('a custom rate of 1 to 2,500 per second is respected, and a lagging clock never makes it exceed the ceiling', () => {
    for (const rate of [1, 20, 100, 1000]) {
      const writes = drain(rate, seeded(11), 10_000);
      expect(writes.length).toBeGreaterThanOrEqual(rate * 9.9);
      expect(writes.length).toBeLessThanOrEqual(rate * 10 + 1);
    }
    // the clock stalls for 30 s and then jumps: the catch-up is bounded by the elapsed time at 2,500/s
    const c = clock();
    const t0 = c.now();
    const load = createDemoLoad({ perSecond: 5000, now: c.now, random: seeded(1) });
    c.advance(30_000);
    const burst = load.next(0);
    expect(burst.length).toBeLessThanOrEqual(MAX_IN_FLIGHT);
    expect(load.summary()).toBeNull();
    load.stop('stopped');
    const s = load.summary();
    expect((s?.sent ?? 0) + (s?.dropped ?? 0)).toBeLessThanOrEqual(
      (2500 * (c.now() - t0)) / 1000 + 1,
    );
  });

  it('finishes by itself at the duration and then plans nothing', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 5, now: c.now, random: seeded(1), durationMs: 2000 });
    expect(load.isRunning()).toBe(true);
    c.advance(2500);
    expect(load.next(0)).toEqual([]);
    expect(load.isRunning()).toBe(false);
    expect(load.summary()?.reason).toBe('finished');
    expect(load.remainingMs()).toBe(0);
  });

  it('reports the time left and the progress', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 5, now: c.now, random: seeded(1) });
    c.advance(15_000);
    expect(load.remainingMs()).toBe(45_000);
    expect(load.progress()).toBe(0.25);
    expect(load.summary()).toBeNull();
    c.advance(120_000);
    expect(load.progress()).toBe(1);
  });
});

describe('the mix (UT-092 and UT-093)', () => {
  it('is about 70% POST and 30% PATCH with a fixed seed', () => {
    const writes = drain(15, seeded(42));
    const posts = writes.filter((w) => w.kind === 'post').length;
    const share = posts / writes.length;
    expect(share).toBeGreaterThan(0.66);
    expect(share).toBeLessThan(0.78);
    // the first write is always a POST: there is nothing to patch yet
    expect(writes[0]?.kind).toBe('post');
    expect(drain(15, seeded(42))).toEqual(writes);
  });

  it('PATCH only touches tickets created in this run, and only priority or description', () => {
    const writes = drain(15, seeded(5));
    const created = new Set<string>();
    for (const w of writes) {
      if (w.kind === 'post') created.add(`id-${w.seq}`);
      else {
        expect(created.has(w.id)).toBe(true);
        expect(['priority', 'description']).toContain(w.field);
      }
    }
    expect(writes.some((w) => w.kind === 'patch')).toBe(true);
    expect(writes.some((w) => w.kind === 'patch' && w.field === 'description')).toBe(true);
    expect(writes.some((w) => w.kind === 'patch' && w.field === 'priority')).toBe(true);
  });

  it('falls back to POST while no ticket of the run exists (a failed POST gives no id)', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 15, now: c.now, random: () => 0.99 });
    const first = load.next(0);
    expect(first.every((w) => w.kind === 'post')).toBe(true);
    c.advance(1000);
    expect(load.next(0).every((w) => w.kind === 'post')).toBe(true);
  });

  it('titles are "Carga de demonstração <n>" with the accents intact', () => {
    const first = drain(5, seeded(1), 1000)[0];
    expect(first?.kind === 'post' && first.title).toBe('Carga de demonstração 1');
  });
});

describe('errors and limits in flight (UT-094 to UT-096)', () => {
  it('three consecutive errors stop the run; a success in between resets the count', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 15, now: c.now, random: seeded(1) });
    const [w] = load.next(0);
    expect(w).toBeDefined();
    const write = w as DemoWrite;
    load.report(write, { ok: false });
    load.report(write, { ok: false });
    load.report(write, { ok: true });
    load.report(write, { ok: false });
    load.report(write, { ok: false });
    expect(load.isRunning()).toBe(true);
    load.report(write, { ok: false });
    expect(load.isRunning()).toBe(false);
    expect(load.summary()).toMatchObject({ reason: 'errors', failed: 5 });
    expect(load.next(0)).toEqual([]);
  });

  it('never has more than 64 requests in flight: due writes beyond the cap are dropped, not queued', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 2500, now: c.now, random: seeded(1) });
    c.advance(100); // 251 writes are due
    const issued = load.next(0);
    expect(issued).toHaveLength(MAX_IN_FLIGHT);
    c.advance(100);
    expect(load.next(MAX_IN_FLIGHT)).toEqual([]); // the API is slow: everything due is dropped
    expect(load.summary()).toBeNull();
    load.stop('stopped');
    expect(load.summary()?.dropped).toBeGreaterThan(0);
  });

  it('property: the issued writes of a tick never exceed the room left under the cap', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 1, max: 5000 }),
        (inFlight, step) => {
          const c = clock();
          const load = createDemoLoad({ perSecond: 15, now: c.now, random: seeded(9) });
          c.advance(step);
          expect(load.next(inFlight).length).toBeLessThanOrEqual(
            Math.max(0, MAX_IN_FLIGHT - inFlight),
          );
        },
      ),
    );
  });

  it('stop, hidden tab and unmount end the run once, keeping the first reason', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 5, now: c.now, random: seeded(1) });
    load.next(0);
    load.stop('hidden');
    load.stop('stopped');
    expect(load.isRunning()).toBe(false);
    expect(load.summary()).toMatchObject({ reason: 'hidden', sent: 1 });
    expect(load.next(0)).toEqual([]);
    const idle = createDemoLoad({ perSecond: 0, now: c.now, random: seeded(1) });
    expect(idle.isRunning()).toBe(false);
  });
});

describe('custom rate input (UT-098)', () => {
  it('accepts integers from 1 to 2,500 and refuses everything else', () => {
    expect(parseCustomRate('1')).toBe(1);
    expect(parseCustomRate(' 20 ')).toBe(20);
    expect(parseCustomRate('100')).toBe(100);
    expect(parseCustomRate('2500')).toBe(2500);
    expect(parseCustomRate('101')).toBe(101);
    for (const bad of ['', '0', '2501', '-5', '1.5', '1e2', '2,5', 'abc', '+3', '10000', '0020x']) {
      expect(parseCustomRate(bad), bad).toBeNull();
    }
  });

  it('property: whatever is typed, an accepted value is an integer within the ceiling', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const v = parseCustomRate(text);
        if (v !== null) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(MAX_CUSTOM_RATE);
        }
      }),
    );
  });
});

describe('texts (UT-097)', () => {
  const base = { requested: 1000, effective: 870.4, elapsedMs: 2000 };

  it('describes the summary: requested, effective, sent, dropped and failed', () => {
    const s = { ...base, sent: 1740, failed: 0, dropped: 12, reason: 'finished' as const };
    expect(summaryLine(s)).toBe(
      'pedido 1.000/s · efetivo 870/s · 1.740 enviadas · 12 descartadas · 0 com erro',
    );
    expect(describeSummary(s)).toBe(
      'Carga concluída: pedido 1.000/s · efetivo 870/s · 1.740 enviadas · 12 descartadas · 0 com erro.',
    );
    expect(describeSummary({ ...s, reason: 'stopped' })).toContain('Carga interrompida');
    expect(describeSummary({ ...s, reason: 'errors' })).toContain('parada após 3 erros seguidos');
    expect(describeSummary({ ...s, reason: 'hidden' })).toContain('aba oculta');
    expect(describeSummary({ ...s, reason: 'unmounted' })).toContain('cancelada');
    expect(describeSummary({ ...s, reason: 'limit' })).toContain('limite de 100.000 escritas');
  });

  it('formats rates whole from 10/s and with one decimal below', () => {
    expect(formatRate(2500)).toBe('2.500');
    expect(formatRate(870.4)).toBe('870');
    expect(formatRate(4.94)).toBe('4,9');
    expect(formatRate(0)).toBe('0,0');
  });

  it('rounds the time left up to whole seconds', () => {
    expect(formatRemaining(59_001)).toBe('60 s');
    expect(formatRemaining(1)).toBe('1 s');
    expect(formatRemaining(-5)).toBe('0 s');
  });
});

describe('effective rate, drops, total cap and the hint (UT-099)', () => {
  it('counts what the browser could not send as dropped and computes the effective rate of the run', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 1000, now: c.now, random: seeded(1) });
    // the browser keeps 64 open and answers none: every later due write is dropped, never queued
    let open = 0;
    for (let i = 0; i < 40; i++) {
      open += load.next(open).length;
      c.advance(50);
    }
    load.stop('stopped');
    const s = load.summary();
    expect(open).toBe(MAX_IN_FLIGHT);
    expect(s?.sent).toBe(MAX_IN_FLIGHT);
    expect(s?.dropped).toBeGreaterThan(1000);
    expect(s?.requested).toBe(1000);
    expect(s?.elapsedMs).toBe(2000);
    expect(s?.effective).toBeCloseTo(MAX_IN_FLIGHT / 2, 5);
    expect((s?.sent ?? 0) + (s?.dropped ?? 0)).toBeLessThanOrEqual(1000 * 2 + 1);
  });

  it('measures the effective rate over about 2 s, and not before', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 100, now: c.now, random: seeded(1) });
    for (let i = 0; i < 20; i++) {
      load.next(0);
      c.advance(50);
    }
    expect(load.liveRate()).toBeNull(); // 1 s in
    for (let i = 0; i < 60; i++) {
      load.next(0);
      c.advance(50);
    }
    expect(load.liveRate()).toBeGreaterThan(95);
    expect(load.liveRate()).toBeLessThanOrEqual(101);
    expect(load.requestedRate()).toBe(100);
  });

  it('ends by itself at the ceiling of writes per run, with the reason limit', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 2500, now: c.now, random: seeded(1), maxTotal: 500 });
    let sent = 0;
    for (let i = 0; i < 200 && load.isRunning(); i++) {
      sent += load.next(0).length;
      c.advance(50);
    }
    expect(load.isRunning()).toBe(false);
    expect(load.summary()).toMatchObject({ reason: 'limit', sent: 500 });
    expect(sent).toBe(500);
    expect(load.next(0)).toEqual([]);
  });

  it('shows the hint once the effective rate stays under 80% of the request for over 3 s, and keeps it', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 1000, now: c.now, random: seeded(1) });
    const seen: boolean[] = [];
    let open = 0;
    for (let i = 0; i < 160; i++) {
      open += load.next(open).length; // never answered: the effective rate collapses
      seen.push(load.limitReached());
      c.advance(50);
    }
    const firstAt = seen.indexOf(true) * 50;
    expect(firstAt).toBeGreaterThan(2000 + HINT_AFTER_MS - 1);
    expect(firstAt).toBeLessThan(2000 + HINT_AFTER_MS + 500);
    expect(seen.slice(seen.indexOf(true)).every(Boolean)).toBe(true);
    expect(LIMIT_HINT).toContain('k6-compare');
  });

  it('never shows the hint when the browser keeps up', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 200, now: c.now, random: seeded(1) });
    for (let i = 0; i < 160; i++) {
      load.next(0);
      c.advance(50);
    }
    expect(load.limitReached()).toBe(false);
  });

  it('forgives the debt of a stalled clock instead of sending a burst, and counts nothing for it', () => {
    const c = clock();
    const load = createDemoLoad({ perSecond: 1000, now: c.now, random: seeded(1) });
    c.advance(20_000);
    const burst = load.next(0);
    expect(burst.length).toBeLessThanOrEqual(MAX_IN_FLIGHT);
    load.stop('stopped');
    const s = load.summary();
    // the catch-up is bounded by a quarter of a second of writes, not twenty seconds
    expect((s?.sent ?? 0) + (s?.dropped ?? 0)).toBeLessThanOrEqual(251);
  });
});
