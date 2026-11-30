/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        writer.js
 * @description k6 writer load: constant-arrival-rate of POST /tickets and PATCH /tickets/{id} (priority or description only).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/* global __ENV, __VU, __ITER */
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const API_URL = (__ENV.API_URL || __ENV.BENCH_API_URL || 'http://api:3000').replace(/\/+$/, '');
const RATE = Number(__ENV.WRITES_PER_SECOND || 20);
const DURATION_SECONDS = Math.max(1, Math.ceil(Number(__ENV.DURATION_SECONDS || 60)));
const CREATE_PCT = Number(__ENV.WRITE_MIX_CREATE_PCT || 70);

const writeDuration = new Trend('write_duration', true);
const writeErrors = new Counter('write_errors');

export const options = {
  scenarios: {
    writer: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: `${DURATION_SECONDS}s`,
      preAllocatedVUs: Math.max(10, Math.ceil(RATE / 2)),
      maxVUs: Math.max(50, RATE * 4),
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  noConnectionReuse: false,
};

const PRIORITIES = ['low', 'normal', 'high'];
const JSON_HEADERS = { headers: { 'Content-Type': 'application/json' } };

// Ids of the seeded tickets, read once so that PATCH never needs a status transition (avoids 409).
export function setup() {
  const res = http.get(`${API_URL}/tickets?limit=500`, { tags: { name: 'setup' } });
  if (res.status !== 200) {
    throw new Error(`setup: GET /tickets respondeu ${res.status}`);
  }
  const page = JSON.parse(res.body);
  return { ids: page.items.map((t) => t.id) };
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function record(res, okStatus) {
  writeDuration.add(res.timings.duration);
  const ok = check(res, { 'status esperado': (r) => r.status === okStatus });
  if (!ok) writeErrors.add(1);
}

export default function (data) {
  const createNew = data.ids.length === 0 || Math.random() * 100 < CREATE_PCT;
  if (createNew) {
    const body = JSON.stringify({
      title: `Escrita k6 ${__VU}-${__ITER}`,
      description: 'ticket criado pelo escritor do benchmark',
      priority: pick(PRIORITIES),
    });
    const res = http.post(`${API_URL}/tickets`, body, {
      ...JSON_HEADERS,
      tags: { name: 'POST /tickets' },
    });
    record(res, 201);
    return;
  }
  const id = pick(data.ids);
  const patch =
    Math.random() < 0.5
      ? { priority: pick(PRIORITIES) }
      : { description: `atualizado pelo k6 em ${Date.now()}` };
  const res = http.patch(`${API_URL}/tickets/${id}`, JSON.stringify(patch), {
    ...JSON_HEADERS,
    tags: { name: 'PATCH /tickets/{id}' },
  });
  record(res, 200);
}
