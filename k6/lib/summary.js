/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        summary.js
 * @description Bridges the window delta to k6 gauges and back, and extracts the k6 summary values used by the round record; pure, no k6 imports.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const KINDS = ['snapshot', 'poll', 'write', 'other'];

/** Names of the gauges that carry the window delta from the observer to handleSummary (prefix `win_`). */
export const FLAT_KEYS = [
  'seconds',
  'reset',
  'http_total',
  'http_5xx',
  'cpu_seconds',
  'published',
  'received',
  'lag_p95_ms',
  'sse_min',
  'sse_max',
  ...['read', 'write'].flatMap((op) => KINDS.map((k) => `db_${op}_${k}`)),
  ...KINDS.map((k) => `http_${k}`),
];

const kindOf = (k) => (KINDS.includes(k) ? k : 'other');

/** Flattens a window delta (see computeDelta) into { key: number } for FLAT_KEYS; null lag becomes -1. */
export function flattenDelta(delta, sse) {
  const flat = Object.fromEntries(FLAT_KEYS.map((k) => [k, 0]));
  flat.seconds = delta.seconds;
  flat.reset = delta.counterReset ? 1 : 0;
  flat.http_total = delta.httpTotal;
  flat.http_5xx = delta.http5xx;
  flat.cpu_seconds = delta.cpuSeconds;
  flat.published = delta.published;
  flat.received = delta.received;
  flat.lag_p95_ms = delta.lagP95Ms === null ? -1 : delta.lagP95Ms;
  flat.sse_min = sse.min;
  flat.sse_max = sse.max;
  for (const [k, v] of Object.entries(delta.dbByKindOp)) {
    const [op, kind] = k.split(':');
    if (op === 'read' || op === 'write') flat[`db_${op}_${kindOf(kind)}`] += v;
  }
  for (const [k, v] of Object.entries(delta.httpByKind)) flat[`http_${kindOf(k)}`] += v;
  return flat;
}

/** Inverse of flattenDelta; returns an empty window (seconds 0) when the observer produced nothing. */
export function deltaFromFlat(get) {
  const g = (k) => {
    const v = get(k);
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const dbByKind = {};
  let reads = 0;
  let writes = 0;
  for (const k of KINDS) {
    const r = g(`db_read_${k}`);
    const w = g(`db_write_${k}`);
    dbByKind[k] = r + w;
    reads += r;
    writes += w;
  }
  const httpByKind = {};
  for (const k of KINDS) httpByKind[k] = g(`http_${k}`);
  const lag = g('lag_p95_ms');
  return {
    delta: {
      seconds: g('seconds'),
      counterReset: g('reset') > 0,
      dbTotal: reads + writes,
      dbReads: reads,
      dbWrites: writes,
      dbByKind,
      httpTotal: g('http_total'),
      http5xx: g('http_5xx'),
      httpByKind,
      cpuSeconds: g('cpu_seconds'),
      published: g('published'),
      received: g('received'),
      lagP95Ms: lag < 0 ? null : lag,
    },
    sse: { min: g('sse_min'), max: g('sse_max') },
  };
}

function val(metrics, name, key, def) {
  const m = metrics[name];
  if (!m || !m.values || typeof m.values[key] !== 'number') return def;
  return m.values[key];
}

function failedThresholds(metrics) {
  const failed = [];
  for (const [name, m] of Object.entries(metrics)) {
    const th = m.thresholds || {};
    for (const [expr, r] of Object.entries(th)) {
      const bad = typeof r === 'object' && r !== null ? r.ok === false : r === true;
      if (bad) failed.push(`${name} ${expr}`);
    }
  }
  return failed;
}

/** Values of the k6 end-of-test `data.metrics` that feed the round record. */
export function k6ValuesFrom(metrics, sse, batch = 1) {
  return {
    writesEmitted: val(metrics, 'writes_emitted', 'count', 0),
    // dropped iterations each stand for `batch` writes that were never sent
    writesDropped: val(metrics, 'dropped_iterations', 'count', 0) * batch,
    writeP95Ms: val(metrics, 'write_duration', 'p(95)', 0),
    writeErrors: val(metrics, 'write_errors', 'count', 0),
    failedRatio: val(metrics, 'http_req_failed{kind:api}', 'rate', 0),
    clientsStarted: val(metrics, 'clients_started', 'count', 0),
    sseConnectedMin: sse.min,
    sseConnectedMax: sse.max,
    delivery: {
      p50: val(metrics, 'delivery_ms', 'med', 0),
      p95: val(metrics, 'delivery_ms', 'p(95)', 0),
      p99: val(metrics, 'delivery_ms', 'p(99)', 0),
      samples: val(metrics, 'delivery_samples', 'count', 0),
    },
    vusPeak: val(metrics, 'vus_max', 'max', 0),
    thresholdsFailed: failedThresholds(metrics),
  };
}
