/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ops.spec.ts
 * @description Operational tests: Grafana provisioning and Prometheus targets of the lab stack.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test } from '@playwright/test';

const GRAFANA = process.env['E2E_GRAFANA_URL'] ?? 'http://localhost:3001';
const PROMETHEUS = process.env['E2E_PROMETHEUS_URL'] ?? 'http://localhost:9090';

test('OT-001: Grafana has the Prometheus datasource and the "Polling vs Events" dashboard', async ({
  request,
}) => {
  const datasources = await request.get(`${GRAFANA}/api/datasources`, {
    headers: { authorization: `Basic ${Buffer.from('admin:admin').toString('base64')}` },
  });
  expect(datasources.ok()).toBe(true);
  const list = (await datasources.json()) as Array<{ type: string; uid: string }>;
  expect(list.some((d) => d.type === 'prometheus' && d.uid === 'prometheus')).toBe(true);

  const search = await request.get(`${GRAFANA}/api/search?query=Polling`);
  expect(search.ok()).toBe(true);
  const dashboards = (await search.json()) as Array<{ uid: string; title: string }>;
  expect(dashboards.some((d) => d.uid === 'pve-overview' && d.title === 'Polling vs Events')).toBe(
    true,
  );
});

test('OT-002: the Prometheus targets are up and the dashboard queries return data', async ({
  request,
}) => {
  const res = await request.get(`${PROMETHEUS}/api/v1/targets`);
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    data: { activeTargets: Array<{ labels: { job: string }; health: string }> };
  };
  const health = new Map(body.data.activeTargets.map((t) => [t.labels.job, t.health]));
  for (const job of ['api', 'postgres', 'redis', 'cadvisor']) {
    expect(health.get(job), `target ${job}`).toBe('up');
  }

  // A panel query that must exist whenever the API is scraped.
  const q = await request.get(`${PROMETHEUS}/api/v1/query`, {
    params: { query: 'sum(db_queries_total)' },
  });
  expect(q.ok()).toBe(true);
  const result = (await q.json()) as { data: { result: unknown[] } };
  expect(result.data.result.length).toBeGreaterThan(0);
});
