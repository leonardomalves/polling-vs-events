/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        polling-clients.js
 * @description Optional cross-check of the Node polling harness: up to 1000 k6 VUs polling GET /tickets?since=cursor.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global __ENV */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const API_URL = (__ENV.API_URL || __ENV.BENCH_API_URL || 'http://api:3000').replace(/\/+$/, '');
const POLL_INTERVAL_MS = Number(__ENV.POLL_INTERVAL_MS || 2000);
const VUS = Math.min(1000, Math.max(1, Number(__ENV.CLIENTS || 1000)));
const DURATION_SECONDS = Math.max(10, Number(__ENV.DURATION_SECONDS || 60));

const deliveryLatency = new Trend('delivery_latency_ms', true);
const deliveredTickets = new Counter('delivered_tickets');

export const options = {
  scenarios: {
    pollers: {
      executor: 'constant-vus',
      vus: VUS,
      duration: `${DURATION_SECONDS}s`,
    },
  },
  thresholds: { http_req_failed: ['rate<0.005'] },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

// Per-VU state (each VU has its own JS runtime).
let cursor = null;
let windowStart = 0;

export function setup() {
  // Same rule as the Node harness: only versions written after the test starts count as deliveries.
  return { windowStart: Date.now() };
}

export default function (data) {
  if (cursor === null) {
    windowStart = data.windowStart;
    const snap = http.get(`${API_URL}/tickets`, { tags: { name: 'GET /tickets (snapshot)' } });
    check(snap, { 'snapshot 200': (r) => r.status === 200 });
    cursor = snap.status === 200 ? JSON.parse(snap.body).cursor : 0;
    // uniform initial delay in [0, interval) to desynchronize clients
    sleep((Math.random() * POLL_INTERVAL_MS) / 1000);
  }
  let more = true;
  while (more) {
    const res = http.get(`${API_URL}/tickets?since=${cursor}`, {
      tags: { name: 'GET /tickets?since' },
    });
    const received = Date.now();
    const ok = check(res, { 'poll 200': (r) => r.status === 200 });
    if (!ok) break;
    const page = JSON.parse(res.body);
    for (const t of page.items) {
      const updated = Date.parse(t.updatedAt);
      if (updated >= windowStart) {
        deliveryLatency.add(received - updated);
        deliveredTickets.add(1);
      }
    }
    cursor = page.cursor;
    more = page.hasMore;
  }
  sleep(POLL_INTERVAL_MS / 1000);
}
