/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        compare.js
 * @description Same k6 test for both modes (MODE=polling|events): writers at a constant rate, polling or SSE clients, and an observer that measures the window by /metrics deltas.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global __ENV */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Gauge, Trend } from 'k6/metrics';
import { readParams } from '../lib/params.js';
import { computeDelta, parsePrometheus, snapshotFrom } from '../lib/prometheus.js';
import { buildRound } from '../lib/report.js';
import { FLAT_KEYS, deltaFromFlat, flattenDelta, k6ValuesFrom } from '../lib/summary.js';

// Validated once, in the init context; an invalid value aborts the test before any request is sent.
const P = readParams(__ENV);
const API = P.apiUrl;
const TOTAL_MS = P.totalSeconds * 1000;
const WARMUP_MS = P.warmupEffective * 1000;
const PRIORITIES = ['low', 'normal', 'high'];
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const writesEmitted = new Counter('writes_emitted');
const writeErrors = new Counter('write_errors');
const writeDuration = new Trend('write_duration', true);
const clientsStarted = new Counter('clients_started');
const deliveryMs = new Trend('delivery_ms');
const deliverySamples = new Counter('delivery_samples');
const sseReconnects = new Counter('sse_reconnects');
const sseRejected = new Counter('sse_rejected');
const sseConnected = new Trend('sse_connected');
const win = Object.fromEntries(FLAT_KEYS.map((k) => [k, new Gauge(`win_${k}`)]));

const plannedIterations =
  P.writer.iterations * Math.ceil(P.totalSeconds / P.writer.timeUnitSeconds);

export const options = {
  scenarios: {
    writers: {
      executor: 'constant-arrival-rate',
      exec: 'writer',
      // WRITES_PER_SECOND writes/s = `rate` iterations per `batch` seconds, each iteration sending `batch` writes
      rate: P.writer.iterations,
      timeUnit: `${P.writer.timeUnitSeconds}s`,
      duration: `${P.totalSeconds}s`,
      preAllocatedVUs: P.writer.preAllocatedVUs,
      maxVUs: P.writer.maxVUs,
      gracefulStop: '5s',
    },
    clients: {
      executor: 'ramping-vus',
      exec: P.mode === 'polling' ? 'pollingClient' : 'eventsClient',
      startVUs: 0,
      stages: [
        { duration: `${P.rampEffective}s`, target: P.clients },
        { duration: `${P.totalSeconds - P.rampEffective}s`, target: P.clients },
      ],
      gracefulRampDown: '0s',
      gracefulStop: '1s',
    },
    observer: {
      executor: 'per-vu-iterations',
      exec: 'observer',
      vus: 1,
      iterations: 1,
      maxDuration: `${P.totalSeconds + 60}s`,
      gracefulStop: '1s',
    },
  },
  thresholds: {
    'http_req_failed{kind:api}': ['rate<0.01'],
    write_duration: ['p(95)<1000'],
    dropped_iterations: [`count<=${Math.ceil(plannedIterations * 0.01)}`],
  },
  batchPerHost: P.writer.batch,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

function api(path, name, extra) {
  return http.get(`${API}${path}`, Object.assign({ tags: { name, kind: 'api' } }, extra || {}));
}

function snapshotOf() {
  const res = http.get(`${API}/metrics`, {
    timeout: '5s',
    tags: { name: 'GET /metrics', kind: 'obs' },
  });
  if (res.status !== 200) return null;
  return snapshotFrom(parsePrometheus(res.body));
}

export function setup() {
  const base = snapshotOf();
  if (base === null) {
    throw new Error(`GET ${API}/metrics não respondeu 200: a API está no ar?`);
  }
  const list = api('/tickets?limit=500', 'setup');
  if (list.status !== 200) throw new Error(`setup: GET /tickets respondeu ${list.status}`);
  const ids = list.json('items').map((t) => t.id);
  // top-up so the PATCH writers always have tickets to change (no status transitions, no 409)
  while (ids.length < P.seedTickets) {
    const res = http.post(
      `${API}/tickets`,
      JSON.stringify({
        title: `Semente k6 ${ids.length + 1}`,
        description: '',
        priority: 'normal',
      }),
      { headers: JSON_HEADERS, tags: { name: 'POST /tickets', kind: 'setup' } },
    );
    if (res.status !== 201) throw new Error(`setup: POST /tickets respondeu ${res.status}`);
    ids.push(res.json('id'));
  }
  return { ids, sseBaseline: base.sseConnected, t0: Date.now() };
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function record(res, okStatus) {
  writesEmitted.add(1);
  writeDuration.add(res.timings.duration);
  if (!check(res, { 'status esperado': (r) => r.status === okStatus })) writeErrors.add(1);
}

function createRequest() {
  const body = JSON.stringify({
    title: `Escrita k6 ${Date.now()}`,
    description: 'ticket criado pela carga k6',
    priority: pick(PRIORITIES),
  });
  return {
    expected: 201,
    req: [
      'POST',
      `${API}/tickets`,
      body,
      { headers: JSON_HEADERS, timeout: '10s', tags: { name: 'POST /tickets', kind: 'api' } },
    ],
  };
}

function patchRequest(ids) {
  const patch =
    Math.random() < 0.5
      ? { priority: pick(PRIORITIES) }
      : { description: `atualizado pelo k6 em ${Date.now()}` };
  return {
    expected: 200,
    req: [
      'PATCH',
      `${API}/tickets/${pick(ids)}`,
      JSON.stringify(patch),
      {
        headers: JSON_HEADERS,
        timeout: '10s',
        tags: { name: 'PATCH /tickets/{id}', kind: 'api' },
      },
    ],
  };
}

export function writer(data) {
  const writes = [];
  for (let i = 0; i < P.writer.batch; i++) {
    writes.push(Math.random() * 100 < P.createPct ? createRequest() : patchRequest(data.ids));
  }
  if (writes.length === 1) {
    const w = writes[0];
    record(http.request(w.req[0], w.req[1], w.req[2], w.req[3]), w.expected);
    return;
  }
  const responses = http.batch(writes.map((w) => w.req));
  for (let i = 0; i < responses.length; i++) record(responses[i], writes[i].expected);
}

// Per-VU state: every VU has its own JavaScript runtime, so module-level variables are not shared.
let state = null;

function loadSnapshot() {
  const res = api('/tickets?limit=100', 'GET /tickets (snapshot)');
  if (res.status !== 200) return false;
  const page = res.json();
  state = { cursor: page.cursor, versions: {}, next: 0 };
  for (const t of page.items) state.versions[t.id] = t.version;
  clientsStarted.add(1);
  return true;
}

export function pollingClient(data) {
  if (state === null) {
    if (!loadSnapshot()) {
      sleep(1);
      return;
    }
    state.next = Date.now() + Math.random() * P.pollIntervalMs; // uniform initial delay
  }
  const wait = state.next - Date.now();
  if (wait > 0) sleep(wait / 1000);
  const windowStart = data.t0 + WARMUP_MS;
  for (;;) {
    const res = api(`/tickets?since=${state.cursor}`, 'GET /tickets?since');
    const receivedAt = Date.now();
    if (res.status !== 200) break;
    const page = res.json();
    for (const t of page.items) {
      const known = state.versions[t.id];
      if (known !== undefined && t.version <= known) continue;
      state.versions[t.id] = t.version;
      const updatedAt = Date.parse(t.updatedAt);
      if (updatedAt >= windowStart) {
        deliveryMs.add(receivedAt - updatedAt);
        deliverySamples.add(1);
      }
    }
    state.cursor = page.cursor;
    if (!page.hasMore) break;
  }
  state.next += P.pollIntervalMs;
  if (state.next < Date.now()) state.next = Date.now(); // fell behind: no catch-up burst
}

export function eventsClient(data) {
  if (state === null && !loadSnapshot()) {
    sleep(1);
    return;
  }
  const remainingMs = data.t0 + TOTAL_MS - Date.now();
  if (remainingMs < 500) {
    sleep(1);
    return;
  }
  // The connection stays open for the rest of the test: the timeout is the expected end of the stream.
  const res = http.get(`${API}/stream?lastEventId=${state.cursor}`, {
    timeout: `${Math.ceil(remainingMs)}ms`,
    responseType: 'none',
    headers: { Accept: 'text/event-stream' },
    tags: { name: 'GET /stream', kind: 'sse' },
    responseCallback: http.expectedStatuses(200),
  });
  if (res.status === 200 || res.status === 0) {
    if (data.t0 + TOTAL_MS - Date.now() > 1500) sseReconnects.add(1);
    sleep(1);
  } else {
    sseRejected.add(1);
    sleep(2);
  }
}

function sleepUntil(epochMs) {
  const wait = epochMs - Date.now();
  if (wait > 0) sleep(wait / 1000);
}

export function observer(data) {
  sleepUntil(data.t0 + WARMUP_MS);
  const a = snapshotOf();
  const tA = Date.now();
  if (a === null) return;
  let min = Infinity;
  let max = 0;
  let last = a;
  let tLast = tA;
  const end = data.t0 + TOTAL_MS;
  while (Date.now() < end) {
    sleepUntil(Math.min(Date.now() + 1000, end));
    const s = snapshotOf();
    if (s === null) continue;
    last = s;
    tLast = Date.now();
    // the last samples race with k6 closing the streams at the end of the test: leave them out of the connection stats
    if (tLast < end - 1500) {
      const own = Math.max(0, s.sseConnected - data.sseBaseline);
      sseConnected.add(own);
      min = Math.min(min, own);
      max = Math.max(max, own);
    }
  }
  const delta = computeDelta(a, last, (tLast - tA) / 1000);
  const flat = flattenDelta(delta, { min: Number.isFinite(min) ? min : 0, max });
  for (const k of FLAT_KEYS) win[k].add(flat[k]);
}

export function handleSummary(data) {
  const metrics = data.metrics;
  const gauge = (k) => {
    const m = metrics[`win_${k}`];
    return m && m.values ? m.values.value : undefined;
  };
  const { delta, sse } = deltaFromFlat(gauge);
  const startedAt = new Date(Date.now() - P.totalSeconds * 1000).toISOString();
  const round = buildRound(P, delta, k6ValuesFrom(metrics, sse, P.writer.batch), startedAt);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const file = P.outFile || `/results/k6/${P.mode}-${stamp}.json`;
  const verdict = round.valid ? 'válida' : `INVÁLIDA (${round.invalidReasons.join('; ')})`;
  const text =
    `\nrodada ${P.mode}: ${round.db.queriesPerSecond.toFixed(1)} queries/s no banco, ` +
    `${round.http.requestsPerSecond.toFixed(1)} req/s HTTP, escritas ${round.writer.emitted}/${round.writer.planned}, ` +
    `rodada ${verdict}\n(${round.note})\n`;
  return { stdout: text, [file]: JSON.stringify(round, null, 2) };
}
