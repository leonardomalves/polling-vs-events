/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        lib.test.mjs
 * @description Tests of the k6 comparison logic (params, /metrics parsing and deltas, validity, table) with the real /metrics fixture; run with node --test.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global URL, structuredClone */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readParams, effectiveTiming } from '../lib/params.js';
import {
  parsePrometheus,
  snapshotFrom,
  computeDelta,
  histogramQuantile,
} from '../lib/prometheus.js';
import {
  buildRound,
  compareRounds,
  evaluateValidity,
  reductionPercent,
  expectedReductionPercent,
  DELIVERY_NA,
} from '../lib/report.js';
import { FLAT_KEYS, flattenDelta, deltaFromFlat, k6ValuesFrom } from '../lib/summary.js';

const FIXTURE = fileURLToPath(
  new URL('../../apps/web/src/test/fixtures/metrics.txt', import.meta.url),
);
const text = readFileSync(FIXTURE, 'utf8');

test('params: defaults, ranges and unknown values', () => {
  const p = readParams({ MODE: 'polling' });
  assert.equal(p.clients, 100);
  assert.equal(p.totalSeconds, p.warmupEffective + p.durationSeconds);
  assert.throws(() => readParams({ MODE: 'polling', CLIENTS: '2001' }), /fora da faixa/);
  assert.throws(
    () => readParams({ MODE: 'polling', WRITES_PER_SECOND: '101' }),
    /WRITES_PER_SECOND/,
  );
  assert.throws(() => readParams({ MODE: 'polling', DURATION_SECONDS: '301' }), /DURATION_SECONDS/);
  assert.throws(() => readParams({ MODE: 'polling', CLIENTS: '1e3' }), /inteiro/);
  assert.throws(() => readParams({ MODE: 'polling', CLIENTS: '-5' }), /inteiro/);
  assert.throws(() => readParams({ MODE: 'both' }), /MODE/);
  assert.throws(() => readParams({ MODE: 'events', API_URL: 'file:///etc/passwd' }), /API_URL/);
  assert.throws(() => readParams({ MODE: 'events', OUT_FILE: '/etc/cron.d/x.json' }), /OUT_FILE/);
  assert.throws(
    () => readParams({ MODE: 'x', CLIENTS: '0' }),
    /MODE[\s\S]*CLIENTS|CLIENTS[\s\S]*MODE/,
  );
});

test('params: empty strings fall back to defaults and effective timing follows docs/03 8.3', () => {
  assert.equal(readParams({ MODE: 'events', CLIENTS: '' }).clients, 100);
  assert.deepEqual(effectiveTiming(1000, 10, 15), { ramp: 10, warmup: 15 });
  assert.deepEqual(effectiveTiming(2000, 10, 15), { ramp: 10, warmup: 15 });
  assert.deepEqual(effectiveTiming(20, 20, 5), { ramp: 20, warmup: 25 });
});

test('prometheus: real fixture is parsed by op, kind and status', () => {
  const s = snapshotFrom(parsePrometheus(text));
  assert.equal(s.db['read:poll'], 114759);
  assert.equal(s.db['write:write'], 9014);
  assert.equal(s.http.poll, 114759);
  assert.equal(s.http.write, 6272 + 2742);
  assert.equal(s.sseConnected, 1);
  assert.equal(s.published, 9014);
  assert.ok(s.cpuSeconds > 286);
  assert.equal(s.http5xx, 0);
  assert.equal(s.lag.at(-1)[0], Infinity);
});

test('deltas: window difference per kind, rates inputs and no negatives after a reset', () => {
  const a = snapshotFrom(parsePrometheus(text));
  const b = structuredClone(a);
  b.db['read:poll'] += 500;
  b.db['write:write'] += 40;
  b.http.poll += 500;
  b.http.write += 40;
  b.httpTotal += 540;
  b.cpuSeconds += 1.5;
  b.published += 40;
  b.lag = b.lag.map(([le, c]) => [le, c + (le >= 0.005 ? 40 : 0)]);
  const d = computeDelta(a, b, 10);
  assert.equal(d.dbReads, 500);
  assert.equal(d.dbWrites, 40);
  assert.equal(d.dbTotal, 540);
  assert.equal(d.dbByKind.poll, 500);
  assert.equal(d.httpByKind.write, 40);
  assert.equal(d.cpuSeconds, 1.5);
  assert.equal(d.counterReset, false);
  assert.ok(d.lagP95Ms !== null && d.lagP95Ms <= 10);

  const reset = computeDelta(b, a, 10);
  assert.equal(reset.counterReset, true);
  assert.equal(reset.dbTotal, 0);
});

test('histogramQuantile: interpolation, empty and +Inf bucket', () => {
  assert.equal(histogramQuantile(0.95, []), null);
  assert.equal(
    histogramQuantile(0.95, [
      [1, 0],
      [Infinity, 0],
    ]),
    null,
  );
  assert.equal(
    histogramQuantile(0.5, [
      [1, 10],
      [2, 20],
      [Infinity, 20],
    ]),
    1,
  );
  assert.equal(
    histogramQuantile(0.75, [
      [1, 10],
      [2, 20],
      [Infinity, 20],
    ]),
    1.5,
  );
  assert.equal(
    histogramQuantile(0.99, [
      [1, 10],
      [Infinity, 20],
    ]),
    1,
  );
});

test('flatten and unflatten the window delta through the gauge names', () => {
  const a = snapshotFrom(parsePrometheus(text));
  const b = structuredClone(a);
  b.db['read:snapshot'] += 7;
  b.db['read:weird'] = 3;
  b.http.snapshot += 7;
  const d = computeDelta(a, b, 5);
  const flat = flattenDelta(d, { min: 18, max: 20 });
  assert.deepEqual(Object.keys(flat).sort(), [...FLAT_KEYS].sort());
  const back = deltaFromFlat((k) => flat[k]);
  assert.equal(back.delta.seconds, 5);
  assert.equal(back.delta.dbByKind.snapshot, 7);
  assert.equal(back.delta.dbByKind.other, 3);
  assert.equal(back.delta.dbReads, 10);
  assert.deepEqual(back.sse, { min: 18, max: 20 });
  const empty = deltaFromFlat(() => undefined);
  assert.equal(empty.delta.seconds, 0);
});

const params = (mode) => ({
  mode,
  clients: 100,
  writesPerSecond: 10,
  durationSeconds: 30,
  pollIntervalMs: 2000,
  rampEffective: 10,
  warmupEffective: 15,
  seedTickets: 50,
  createPct: 70,
});
const delta = (total) => ({
  seconds: 30,
  counterReset: false,
  dbTotal: total,
  dbReads: total - 300,
  dbWrites: 300,
  dbByKind: { poll: total - 300, write: 300 },
  httpTotal: total + 100,
  http5xx: 0,
  httpByKind: { poll: total - 300, write: 300 },
  cpuSeconds: 6,
  published: 300,
  received: 300,
  lagP95Ms: 4.5,
});
const k6 = (over = {}) => ({
  writesEmitted: 300,
  writesDropped: 0,
  writeP95Ms: 8,
  writeErrors: 0,
  failedRatio: 0,
  clientsStarted: 100,
  sseConnectedMin: 100,
  sseConnectedMax: 100,
  delivery: { p50: 900, p95: 1800, p99: 1950, samples: 3000 },
  thresholdsFailed: [],
  ...over,
});

test('validity: ok, under-delivered writes, missing clients, 5xx and reset', () => {
  const ok = {
    clientsTarget: 100,
    clientsConnected: 100,
    writesPlanned: 300,
    writesEmitted: 300,
    http5xx: 0,
    httpTotal: 1000,
    failedRatio: 0,
    counterReset: false,
    seconds: 30,
  };
  assert.deepEqual(evaluateValidity(ok), []);
  assert.match(
    evaluateValidity({ ...ok, writesEmitted: 290 }).join(),
    /escritas emitidas abaixo de 99%/,
  );
  assert.match(
    evaluateValidity({ ...ok, clientsConnected: 90 }).join(),
    /clientes conectados abaixo/,
  );
  assert.match(evaluateValidity({ ...ok, http5xx: 10 }).join(), /5xx/);
  assert.match(evaluateValidity({ ...ok, failedRatio: 0.02 }).join(), /falha/);
  assert.match(evaluateValidity({ ...ok, counterReset: true }).join(), /reiniciaram/);
  assert.match(evaluateValidity({ ...ok, writesPlanned: 0 }).join(), /nenhuma escrita/);
  assert.match(evaluateValidity({ ...ok, seconds: 0 }).join(), /janela/);
});

test('round: polling measures delivery, events never invents it', () => {
  const p = buildRound(params('polling'), delta(1600), k6(), '2026-11-30T00:00:00Z');
  const e = buildRound(params('events'), delta(310), k6(), '2026-11-30T00:00:00Z');
  assert.equal(p.indicative, true);
  assert.equal(p.delivery.measurable, true);
  assert.equal(p.delivery.p95, 1800);
  assert.equal(e.delivery.measurable, false);
  assert.equal(e.delivery.note, DELIVERY_NA);
  assert.equal(e.delivery.p95, undefined);
  assert.equal(p.valid, true);
  assert.ok(Math.abs(p.db.queriesPerSecond - 1600 / 30) < 1e-9);
  assert.equal(
    buildRound(params('events'), delta(310), k6({ sseConnectedMin: 50 }), 'x').valid,
    false,
  );
});

test('compare: reduction, theoretical expectation and a table that says delivery is n/d for events', () => {
  assert.equal(reductionPercent(0, 5), null);
  assert.ok(Math.abs(reductionPercent(100, 10) - 90) < 1e-9);
  assert.ok(Math.abs(expectedReductionPercent(1000, 2000, 20) - 96.15) < 0.01);
  const p = buildRound(params('polling'), delta(1600), k6(), 'x');
  const e = buildRound(
    params('events'),
    delta(310),
    k6({ writesEmitted: 100, writesDropped: 50 }),
    'x',
  );
  const cmp = compareRounds(p, e);
  assert.ok(Math.abs(cmp.reductionPercent - (1 - 310 / 1600) * 100) < 1e-9);
  assert.match(cmp.text, /Redução de queries\/s no banco/);
  assert.match(cmp.text, /indicativo; a medição de referência é o make bench/);
  assert.match(cmp.text, /n\/d no k6; use a tela \/events ou make bench/);
  assert.match(cmp.text, /Rodada events INVÁLIDA/);
  assert.doesNotMatch(cmp.text, /NaN|undefined/);
});

test('k6 summary values: thresholds, trends and missing metrics', () => {
  const metrics = {
    writes_emitted: { values: { count: 290 } },
    dropped_iterations: { values: { count: 10 } },
    write_duration: { values: { 'p(95)': 12.5 } },
    'http_req_failed{kind:api}': {
      values: { rate: 0.001 },
      thresholds: { 'rate<0.01': { ok: true } },
    },
    delivery_ms: { values: { med: 10, 'p(95)': 20, 'p(99)': 30 } },
    delivery_samples: { values: { count: 5 } },
    clients_started: { values: { count: 99 } },
    write_duration2: { thresholds: { 'p(95)<1': { ok: false } } },
  };
  const v = k6ValuesFrom(metrics, { min: 1, max: 2 });
  assert.equal(v.writesEmitted + v.writesDropped, 300);
  assert.equal(v.writeP95Ms, 12.5);
  assert.equal(v.delivery.p95, 20);
  assert.equal(v.clientsStarted, 99);
  assert.deepEqual(v.thresholdsFailed, ['write_duration2 p(95)<1']);
  assert.equal(k6ValuesFrom({}, { min: 0, max: 0 }).writesEmitted, 0);
});
