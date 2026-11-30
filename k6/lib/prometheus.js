/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        prometheus.js
 * @description Prometheus text parser, API metric snapshots and window deltas (by op, kind, status), plus a histogram quantile; pure, no k6 imports.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

const LINE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+(\S+)(?:\s+\d+)?$/;

/** Parses the Prometheus text format into [{name, labels, value}]; comments and malformed lines are skipped. */
export function parsePrometheus(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = LINE.exec(line);
    if (!m) continue;
    const value = m[3] === '+Inf' ? Infinity : Number(m[3]);
    if (Number.isNaN(value)) continue;
    const labels = {};
    if (m[2]) {
      const re = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g;
      let lm = re.exec(m[2]);
      while (lm !== null) {
        labels[lm[1]] = lm[2].replace(/\\(.)/g, '$1');
        lm = re.exec(m[2]);
      }
    }
    out.push({ name: m[1], labels, value });
  }
  return out;
}

function add(map, key, v) {
  map[key] = (map[key] || 0) + v;
}

/** Reduces the parsed lines to the numbers the comparison needs. Missing series yield zeros. */
export function snapshotFrom(lines) {
  const s = {
    db: {}, // "<op>:<kind>" -> counter
    http: {}, // kind -> counter
    http5xx: 0,
    httpTotal: 0,
    cpuSeconds: 0,
    sseConnected: 0,
    published: 0,
    received: 0,
    lag: [], // [[le, cumulative count]] sorted by le
  };
  for (const l of lines) {
    switch (l.name) {
      case 'db_queries_total':
        add(s.db, `${l.labels.op || 'unknown'}:${l.labels.kind || 'other'}`, l.value);
        break;
      case 'http_requests_total':
        add(s.http, l.labels.kind || 'other', l.value);
        s.httpTotal += l.value;
        if (/^5/.test(l.labels.status || '')) s.http5xx += l.value;
        break;
      case 'process_cpu_seconds_total':
        s.cpuSeconds = l.value;
        break;
      case 'sse_clients_connected':
        s.sseConnected = l.value;
        break;
      case 'events_published_total':
        if (l.labels.result === 'ok') s.published += l.value;
        break;
      case 'events_received_total':
        if (l.labels.result === 'ok') s.received += l.value;
        break;
      case 'sse_event_lag_seconds_bucket':
        s.lag.push([l.labels.le === '+Inf' ? Infinity : Number(l.labels.le), l.value]);
        break;
      default:
        break;
    }
  }
  s.lag.sort((a, b) => a[0] - b[0]);
  return s;
}

/**
 * Prometheus-style quantile over cumulative buckets [[le, count]] (linear interpolation inside the bucket);
 * null when there are no observations. The last finite bound is returned when the quantile falls in +Inf.
 */
export function histogramQuantile(q, buckets) {
  if (buckets.length === 0) return null;
  const total = buckets[buckets.length - 1][1];
  if (!(total > 0)) return null;
  const rank = q * total;
  let prevLe = 0;
  let prevCount = 0;
  for (const [le, count] of buckets) {
    if (count >= rank) {
      if (le === Infinity) return prevLe;
      if (count === prevCount) return le;
      return prevLe + (le - prevLe) * ((rank - prevCount) / (count - prevCount));
    }
    prevLe = le;
    prevCount = count;
  }
  return prevLe;
}

/**
 * Difference between two snapshots over `seconds`. Counters that went down (API restart) set `counterReset`
 * and are clamped to zero so a restart can never produce negative rates.
 */
export function computeDelta(a, b, seconds) {
  let counterReset = false;
  const diff = (x, y) => {
    if (y < x) {
      counterReset = true;
      return 0;
    }
    return y - x;
  };
  const keys = (m1, m2) => Array.from(new Set([...Object.keys(m1), ...Object.keys(m2)]));
  const db = {};
  for (const k of keys(a.db, b.db)) db[k] = diff(a.db[k] || 0, b.db[k] || 0);
  const http = {};
  for (const k of keys(a.http, b.http)) http[k] = diff(a.http[k] || 0, b.http[k] || 0);
  const lagCumulative = b.lag.map(([le, c]) => {
    const prev = a.lag.find((x) => x[0] === le);
    return [le, diff(prev ? prev[1] : 0, c)];
  });
  const sum = (m, op) =>
    Object.entries(m)
      .filter(([k]) => op === undefined || k.startsWith(`${op}:`))
      .reduce((acc, [, v]) => acc + v, 0);
  const lagP95 = histogramQuantile(0.95, lagCumulative);
  return {
    seconds,
    counterReset,
    dbTotal: sum(db),
    dbReads: sum(db, 'read'),
    dbWrites: sum(db, 'write'),
    dbByKind: byKind(db),
    dbByKindOp: db,
    httpTotal: diff(a.httpTotal, b.httpTotal),
    http5xx: diff(a.http5xx, b.http5xx),
    httpByKind: http,
    cpuSeconds: diff(a.cpuSeconds, b.cpuSeconds),
    published: diff(a.published, b.published),
    received: diff(a.received, b.received),
    lagObservations: lagCumulative.length > 0 ? lagCumulative[lagCumulative.length - 1][1] : 0,
    lagP95Ms: lagP95 === null ? null : lagP95 * 1000,
  };
}

function byKind(db) {
  const out = {};
  for (const [k, v] of Object.entries(db)) {
    const kind = k.slice(k.indexOf(':') + 1);
    out[kind] = (out[kind] || 0) + v;
  }
  return out;
}
