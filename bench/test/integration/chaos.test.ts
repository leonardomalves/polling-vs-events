/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        chaos.test.ts
 * @description Chaos scenarios CH-001..003 against a simulated API: observation flow, evaluation rules, retry-once and report rendering.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evaluateChaos, renderChaosReport, runChaosScenario } from '../../src/chaos.js';
import type { ChaosDeps, ChaosEnv, ChaosObservations, ChaosSettings } from '../../src/chaos.js';
import { fetchMetrics } from '../../src/samplers/apiMetrics.js';
import { FakeApi } from './fakeApi.js';

let api: FakeApi;
beforeEach(async () => {
  api = new FakeApi();
  await api.start();
});
afterEach(async () => {
  await api.stop();
});

const settings: ChaosSettings = {
  clients: 10,
  writesPerSecond: 10,
  durationSeconds: 7,
  failAtSeconds: 2,
  settleSeconds: 4,
  outageSeconds: { 'CH-001': 1, 'CH-002': 0, 'CH-003': 1.5 },
  resetJitterMs: 50,
  seedTickets: 5,
};

function envOf(): ChaosEnv {
  return {
    apiUrl: api.url,
    containers: { postgres: 'pg', api: 'api', redis: 'redis' },
    harnessWorkers: 0,
  };
}

/** Fake Docker control wired to the simulated API switches. */
function depsOf(calls: string[] = []): ChaosDeps {
  let baseline = 0;
  return {
    seed: async (n) => {
      api.clear();
      for (let i = 0; i < n; i++) api.seedTicket(`seed ${i}`);
    },
    currentCursor: async () => (baseline = api.seq),
    ticketVersionsSince: async (cursor) =>
      [...api.tickets.values()]
        .filter((t) => t.changeSeq > (cursor || baseline))
        .map((t) => [t.id, t.version] as [string, number]),
    seededIds: async () => [...api.tickets.keys()],
    stopContainer: async (name) => {
      calls.push(`stop ${name}`);
      if (name === 'redis') api.subscriberUp = 0;
      if (name === 'pg') api.dbDown = true;
    },
    startContainer: async (name) => {
      calls.push(`start ${name}`);
      if (name === 'redis') {
        api.subscriberUp = 1;
        api.broadcastReset();
      }
      if (name === 'pg') api.dbDown = false;
    },
    restartContainer: async (name) => {
      calls.push(`restart ${name}`);
      api.dropStreams();
    },
    fetchMetrics: () => fetchMetrics(api.url),
  };
}

describe('chaos scenarios against a simulated API', () => {
  it('CH-001: Redis down, reset to clients, writes keep returning 201, convergence', async () => {
    const calls: string[] = [];
    const r = await runChaosScenario('CH-001', envOf(), depsOf(calls), settings);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.passed).toBe(true);
    expect(calls).toEqual(['stop redis', 'start redis']);
  }, 60_000);

  it('CH-002: API restart, clients reconnect and converge', async () => {
    const calls: string[] = [];
    const r = await runChaosScenario('CH-002', envOf(), depsOf(calls), settings);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(calls).toEqual(['restart api']);
  }, 60_000);

  it('CH-003: Postgres down gives 503 dependency_unavailable, streams stay open, recovery', async () => {
    const calls: string[] = [];
    const r = await runChaosScenario('CH-003', envOf(), depsOf(calls), settings);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(calls).toEqual(['stop pg', 'start pg']);
    expect(r.checks.map((c) => c.name)).toContain('recuperação em menos de 30 s');
  }, 60_000);

  it('a failing scenario is retried once and the second outcome decides', async () => {
    const deps = depsOf();
    let starts = 0;
    // Redis never goes down for the subscriber gauge: CH-001 must fail twice
    const broken: ChaosDeps = {
      ...deps,
      stopContainer: async () => {
        starts++;
      },
    };
    const r = await runChaosScenario('CH-001', envOf(), broken, {
      ...settings,
      durationSeconds: 4,
      settleSeconds: 2,
    });
    expect(r.passed).toBe(false);
    expect(r.attempts).toBe(2);
    expect(starts).toBe(2);
    expect(r.checks.some((c) => !c.ok && c.name.startsWith('redis_subscriber_connected'))).toBe(
      true,
    );
  }, 90_000);
});

describe('evaluateChaos rules', () => {
  const base: ChaosObservations = {
    failAtMs: 1000,
    restoredAtMs: 2000,
    clients: 100,
    posts: [{ atMs: 1500, status: 201 }],
    gets: [{ atMs: 1500, status: 200 }],
    readyz: [{ atMs: 1500, status: 200 }],
    subscriber: [
      { atMs: 900, value: 1 },
      { atMs: 1500, value: 0 },
      { atMs: 2500, value: 1 },
    ],
    connected: [{ atMs: 1500, value: 100 }],
    resets: 3,
    publishErrors: 2,
    recoveredAtMs: 2500,
    convergence: { clients: 100, converged: 100, diverged: 0 },
  };

  it('CH-001 passes with the documented behavior and fails on each missing piece', () => {
    expect(evaluateChaos('CH-001', base).every((c) => c.ok)).toBe(true);
    const fails = (over: Partial<ChaosObservations>): string[] =>
      evaluateChaos('CH-001', { ...base, ...over })
        .filter((c) => !c.ok)
        .map((c) => c.name);
    expect(fails({ resets: 0 })).toEqual(['clientes receberam reset']);
    expect(fails({ posts: [{ atMs: 1, status: 503 }] })).toEqual([
      'POST /tickets segue respondendo 201',
    ]);
    expect(fails({ posts: [] })).toEqual(['POST /tickets segue respondendo 201']);
    expect(fails({ publishErrors: 0 })).toEqual(['events_published_total{result="error"} > 0']);
    expect(fails({ publishErrors: null })).toEqual(['events_published_total{result="error"} > 0']);
    expect(fails({ gets: [{ atMs: 1, status: 500 }] })).toEqual(['nenhum 5xx em GET /tickets']);
    expect(fails({ subscriber: [] })).toEqual(['redis_subscriber_connected vai a 0 e volta a 1']);
    expect(fails({ subscriber: [{ atMs: 1, value: null }] })).toEqual([
      'redis_subscriber_connected vai a 0 e volta a 1',
    ]);
    expect(fails({ convergence: { clients: 100, converged: 99, diverged: 1 } })).toEqual([
      'convergência',
    ]);
    expect(fails({ convergence: null })).toEqual(['convergência']);
  });

  it('CH-002 needs reconnected clients and convergence', () => {
    expect(evaluateChaos('CH-002', base).every((c) => c.ok)).toBe(true);
    const bad = evaluateChaos('CH-002', { ...base, connected: [{ atMs: 3000, value: 50 }] });
    expect(bad.filter((c) => !c.ok).map((c) => c.name)).toEqual(['clientes reconectaram']);
  });

  it('CH-003 checks 503 codes, open streams and recovery under 30 s', () => {
    const ch3: ChaosObservations = {
      ...base,
      readyz: [{ atMs: 1500, status: 503 }],
      posts: [{ atMs: 1500, status: 503, code: 'dependency_unavailable' }],
      gets: [{ atMs: 1500, status: 503, code: 'dependency_unavailable' }],
    };
    expect(evaluateChaos('CH-003', ch3).every((c) => c.ok)).toBe(true);
    const names = (o: ChaosObservations): string[] =>
      evaluateChaos('CH-003', o)
        .filter((c) => !c.ok)
        .map((c) => c.name);
    expect(names({ ...ch3, recoveredAtMs: 2000 + 30_000 })).toEqual([
      'recuperação em menos de 30 s',
    ]);
    expect(names({ ...ch3, recoveredAtMs: null })).toEqual(['recuperação em menos de 30 s']);
    expect(names({ ...ch3, connected: [{ atMs: 1500, value: 10 }] })).toEqual([
      'stream existente permanece aberto',
    ]);
    expect(names({ ...ch3, connected: [] })).toEqual(['stream existente permanece aberto']);
    expect(names({ ...ch3, readyz: [] })).toEqual(['/readyz responde 503 durante a queda']);
    expect(names({ ...ch3, posts: [{ atMs: 1500, status: 500 }] })).toEqual([
      'POST responde 503 dependency_unavailable',
    ]);
    expect(names({ ...ch3, gets: [] })).toEqual([
      'GET /tickets responde 503 dependency_unavailable',
    ]);
  });

  it('renders a Markdown report with one section per scenario', () => {
    const md = renderChaosReport(
      [
        {
          id: 'CH-001',
          passed: true,
          attempts: 1,
          checks: [{ name: 'a | b', ok: true, detail: 'x' }],
        },
        {
          id: 'CH-002',
          passed: false,
          attempts: 2,
          checks: [{ name: 'c', ok: false, detail: 'y' }],
        },
      ],
      '2026-01-01T00:00:00.000Z',
      settings,
    );
    expect(md).toContain('## CH-001: PASS (1 tentativa)');
    expect(md).toContain('## CH-002: FAIL (2 tentativas)');
    expect(md).toContain('a \\| b');
    expect(md).toContain('falhou');
  });
});
