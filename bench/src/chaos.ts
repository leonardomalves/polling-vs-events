/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        chaos.ts
 * @description Chaos scenarios CH-001 (Redis down), CH-002 (API restart), CH-003 (Postgres down) with convergence checks (docs/04 section 4.6).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Harness } from './clients/harness.js';
import { getJson, getText, sendJson, sleep, trimBase } from './http.js';
import type { MetricLine } from './samplers/apiMetrics.js';
import { sumMetric } from './samplers/apiMetrics.js';
import type { VerifyResult } from './clients/host.js';

export type ChaosId = 'CH-001' | 'CH-002' | 'CH-003';

export interface ChaosSettings {
  clients: number;
  writesPerSecond: number;
  /** Total scenario duration, seconds. */
  durationSeconds: number;
  /** Fault injection instant, seconds after the start. */
  failAtSeconds: number;
  /** Time given to the clients to converge after the writes stop. */
  settleSeconds: number;
  /** How long the stopped service stays down (CH-001 5 s, CH-003 10 s). */
  outageSeconds: Record<ChaosId, number>;
  resetJitterMs: number;
  seedTickets: number;
}

/** Defaults of docs/04 section 4.6. */
export const CHAOS_DEFAULTS: ChaosSettings = {
  clients: 200,
  writesPerSecond: 10,
  durationSeconds: 60,
  failAtSeconds: 20,
  settleSeconds: 15,
  outageSeconds: { 'CH-001': 5, 'CH-002': 0, 'CH-003': 10 },
  resetJitterMs: 2000,
  seedTickets: 200,
};

export interface Obs {
  atMs: number;
  /** HTTP status, 0 for a network error. */
  status: number;
  /** `code` of the problem+json body, when present. */
  code?: string;
}

export interface ChaosObservations {
  failAtMs: number;
  /** Instant the faulty service was brought back (for a restart, when the restart call returned). */
  restoredAtMs: number;
  clients: number;
  posts: Obs[];
  gets: Obs[];
  readyz: Obs[];
  subscriber: Array<{ atMs: number; value: number | null }>;
  connected: Array<{ atMs: number; value: number }>;
  resets: number;
  publishErrors: number | null;
  /** First instant after the restore at which /readyz answered 200 and a POST answered 201. */
  recoveredAtMs: number | null;
  convergence: VerifyResult | null;
}

export interface ChaosCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ChaosResult {
  id: ChaosId;
  passed: boolean;
  attempts: number;
  checks: ChaosCheck[];
}

const check = (name: string, ok: boolean, detail: string): ChaosCheck => ({ name, ok, detail });

/** Pure evaluation of the observations of one scenario against the expected results of docs/04 section 4.6. */
export function evaluateChaos(id: ChaosId, o: ChaosObservations): ChaosCheck[] {
  const out: ChaosCheck[] = [];
  const conv = o.convergence;
  out.push(
    check(
      'convergência',
      conv !== null && conv.converged === conv.clients && conv.clients > 0,
      conv
        ? `${conv.converged} de ${conv.clients} clientes convergiram`
        : 'verificação não executada',
    ),
  );

  const lastConnected = o.connected[o.connected.length - 1]?.value ?? 0;
  const outage = (t: number): boolean => t >= o.failAtMs && t <= o.restoredAtMs;

  if (id === 'CH-001') {
    const gauge = o.subscriber.filter((s) => s.value !== null);
    const wentDown = gauge.some((s) => s.value === 0);
    const lastGauge = gauge[gauge.length - 1]?.value ?? null;
    out.push(
      check(
        'redis_subscriber_connected vai a 0 e volta a 1',
        wentDown && lastGauge === 1,
        gauge.length === 0
          ? 'métrica ausente'
          : `foi a 0: ${wentDown}; valor final: ${String(lastGauge)}`,
      ),
    );
    out.push(check('clientes receberam reset', o.resets > 0, `${o.resets} resets recebidos`));
    const bad = o.posts.filter((p) => p.status !== 201);
    out.push(
      check(
        'POST /tickets segue respondendo 201',
        o.posts.length > 0 && bad.length === 0,
        `${o.posts.length - bad.length} de ${o.posts.length} respostas 201`,
      ),
    );
    out.push(
      check(
        'events_published_total{result="error"} > 0',
        (o.publishErrors ?? 0) > 0,
        `valor final: ${String(o.publishErrors)}`,
      ),
    );
    const get5xx = o.gets.filter((g) => g.status >= 500 || g.status === 0);
    out.push(
      check(
        'nenhum 5xx em GET /tickets',
        get5xx.length === 0,
        `${get5xx.length} falhas em ${o.gets.length} leituras`,
      ),
    );
  } else if (id === 'CH-002') {
    out.push(
      check(
        'clientes reconectaram',
        o.clients > 0 && lastConnected >= Math.ceil(o.clients * 0.99),
        `${lastConnected} de ${o.clients} conectados ao final`,
      ),
    );
    out.push(
      check('resets recebidos (informativo)', true, `${o.resets} resets recebidos após o reinício`),
    );
  } else {
    const readyzOut = o.readyz.filter((r) => outage(r.atMs));
    out.push(
      check(
        '/readyz responde 503 durante a queda',
        readyzOut.some((r) => r.status === 503),
        `${readyzOut.filter((r) => r.status === 503).length} respostas 503 em ${readyzOut.length}`,
      ),
    );
    const postsOut = o.posts.filter((p) => outage(p.atMs));
    out.push(
      check(
        'POST responde 503 dependency_unavailable',
        postsOut.some((p) => p.status === 503 && p.code === 'dependency_unavailable'),
        `${postsOut.filter((p) => p.status === 503 && p.code === 'dependency_unavailable').length} em ${postsOut.length}`,
      ),
    );
    const getsOut = o.gets.filter((g) => outage(g.atMs));
    out.push(
      check(
        'GET /tickets responde 503 dependency_unavailable',
        getsOut.some((g) => g.status === 503 && g.code === 'dependency_unavailable'),
        `${getsOut.filter((g) => g.status === 503 && g.code === 'dependency_unavailable').length} em ${getsOut.length}`,
      ),
    );
    const during = o.connected.filter((c) => outage(c.atMs));
    const minConnected = during.length > 0 ? Math.min(...during.map((c) => c.value)) : 0;
    out.push(
      check(
        'stream existente permanece aberto',
        during.length > 0 && minConnected >= Math.ceil(o.clients * 0.99),
        `mínimo de ${minConnected} de ${o.clients} conectados durante a queda`,
      ),
    );
    const recoveryMs = o.recoveredAtMs === null ? null : o.recoveredAtMs - o.restoredAtMs;
    out.push(
      check(
        'recuperação em menos de 30 s',
        recoveryMs !== null && recoveryMs < 30_000,
        recoveryMs === null
          ? 'não recuperou'
          : `${(recoveryMs / 1000).toFixed(1)} s após o retorno do serviço`,
      ),
    );
  }
  return out;
}

export interface ChaosDeps {
  seed(count: number): Promise<void>;
  currentCursor(): Promise<number>;
  ticketVersionsSince(cursor: number): Promise<Array<[string, number]>>;
  seededIds(): Promise<string[]>;
  stopContainer(name: string): Promise<void>;
  startContainer(name: string): Promise<void>;
  restartContainer(name: string): Promise<void>;
  fetchMetrics(): Promise<MetricLine[]>;
  log?: (line: string) => void;
}

export interface ChaosEnv {
  apiUrl: string;
  containers: { postgres: string; api: string; redis: string };
  harnessWorkers: number;
}

/** Waits until /readyz answers 200 (used between scenarios). */
export async function waitReady(apiUrl: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const { status } = await getText(`${trimBase(apiUrl)}/readyz`, { timeoutMs: 2000 });
      if (status === 200) return true;
    } catch {
      // keep waiting
    }
    await sleep(500);
  }
  return false;
}

async function timed(fn: () => Promise<{ status: number; body: unknown }>): Promise<Obs> {
  const atMs = Date.now();
  try {
    const { status, body } = await fn();
    const code =
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { code?: unknown }).code === 'string'
        ? (body as { code: string }).code
        : undefined;
    return { atMs, status, ...(code ? { code } : {}) };
  } catch {
    return { atMs, status: 0 };
  }
}

/** Runs one scenario once and returns its observations. */
export async function observeScenario(
  id: ChaosId,
  env: ChaosEnv,
  deps: ChaosDeps,
  s: ChaosSettings,
): Promise<ChaosObservations> {
  const log = deps.log ?? (() => undefined);
  const api = trimBase(env.apiUrl);
  await deps.seed(s.seedTickets);
  const baseline = await deps.currentCursor();
  const ids = await deps.seededIds();

  const harness = new Harness({
    mode: 'events',
    apiUrl: env.apiUrl,
    clients: s.clients,
    workers: env.harnessWorkers,
    rampSeconds: Math.max(1, s.clients / 200),
    pollIntervalMs: 2000,
    resetJitterMs: s.resetJitterMs,
    snapshotLimit: 100,
    seed: 42,
  });

  const obs: ChaosObservations = {
    failAtMs: 0,
    restoredAtMs: 0,
    clients: s.clients,
    posts: [],
    gets: [],
    readyz: [],
    subscriber: [],
    connected: [],
    resets: 0,
    publishErrors: null,
    recoveredAtMs: null,
    convergence: null,
  };

  let running = true;
  let writing = true;
  const background: Promise<void>[] = [];
  const every = (ms: number, fn: () => Promise<void>): void => {
    background.push(
      (async () => {
        while (running) {
          const t0 = Date.now();
          await fn().catch(() => undefined);
          await sleep(Math.max(0, ms - (Date.now() - t0)));
        }
      })(),
    );
  };

  try {
    await harness.start();
    const connected = await harness.waitConnected(s.clients, 30_000 + s.clients * 20);
    log(`[${id}] ${connected} de ${s.clients} clientes conectados`);
    const t0 = Date.now();

    // writer: POST (70%) and PATCH of priority at the configured rate
    let n = 0;
    const writeEveryMs = 1000 / s.writesPerSecond;
    background.push(
      (async () => {
        let next = Date.now();
        while (running && writing) {
          const create = ids.length === 0 || n++ % 10 < 7;
          void (async () => {
            if (create) {
              obs.posts.push(
                await timed(() =>
                  sendJson(
                    'POST',
                    `${api}/tickets`,
                    { title: `Caos ${id} ${n}`, priority: 'normal' },
                    { timeoutMs: 5000 },
                  ),
                ),
              );
            } else {
              const target = ids[Math.floor(Math.random() * ids.length)] as string;
              await timed(() =>
                sendJson(
                  'PATCH',
                  `${api}/tickets/${target}`,
                  { priority: 'high' },
                  { timeoutMs: 5000 },
                ),
              );
            }
          })();
          next += writeEveryMs;
          await sleep(Math.max(0, next - Date.now()));
        }
      })(),
    );
    every(250, async () => {
      obs.gets.push(await timed(() => getJson(`${api}/tickets?limit=1`, { timeoutMs: 3000 })));
    });
    every(250, async () => {
      obs.readyz.push(await timed(() => getJson(`${api}/readyz`, { timeoutMs: 3000 })));
    });
    every(500, async () => {
      const now = Date.now();
      obs.connected.push({ atMs: now, value: (await harness.stats()).connected });
      try {
        const lines = await deps.fetchMetrics();
        obs.subscriber.push({ atMs: now, value: sumMetric(lines, 'redis_subscriber_connected') });
      } catch {
        obs.subscriber.push({ atMs: now, value: null });
      }
    });

    await sleep(Math.max(0, t0 + s.failAtSeconds * 1000 - Date.now()));
    obs.failAtMs = Date.now();
    log(`[${id}] injetando falha`);
    const outageMs = s.outageSeconds[id] * 1000;
    if (id === 'CH-001') {
      await deps.stopContainer(env.containers.redis);
      await sleep(outageMs);
      await deps.startContainer(env.containers.redis);
    } else if (id === 'CH-002') {
      await deps.restartContainer(env.containers.api);
    } else {
      await deps.stopContainer(env.containers.postgres);
      await sleep(outageMs);
      await deps.startContainer(env.containers.postgres);
    }
    obs.restoredAtMs = Date.now();
    log(`[${id}] serviço de volta; observando recuperação`);

    // recovery: first instant after restore with /readyz 200 and a successful POST
    const recoveryDeadline = obs.restoredAtMs + 60_000;
    while (Date.now() < recoveryDeadline && obs.recoveredAtMs === null) {
      const ready = await timed(() => getJson(`${api}/readyz`, { timeoutMs: 3000 }));
      if (ready.status === 200) {
        const post = await timed(() =>
          sendJson(
            'POST',
            `${api}/tickets`,
            { title: `Caos ${id} recuperação` },
            { timeoutMs: 3000 },
          ),
        );
        if (post.status === 201) obs.recoveredAtMs = post.atMs;
      }
      if (obs.recoveredAtMs === null) await sleep(250);
    }

    await sleep(Math.max(0, t0 + s.durationSeconds * 1000 - Date.now()));
    writing = false;
    log(`[${id}] escritas encerradas; aguardando convergência (até ${s.settleSeconds}s)`);

    const settleDeadline = Date.now() + s.settleSeconds * 1000;
    for (;;) {
      const expected = await deps.ticketVersionsSince(baseline);
      obs.convergence = await harness.verify(expected);
      if (obs.convergence.converged === obs.convergence.clients || Date.now() >= settleDeadline)
        break;
      await sleep(1000);
    }
    obs.resets = (await harness.stats()).resets;
    try {
      const lines = await deps.fetchMetrics();
      obs.publishErrors = sumMetric(lines, 'events_published_total', { result: 'error' });
    } catch {
      obs.publishErrors = null;
    }
  } finally {
    running = false;
    writing = false;
    await Promise.allSettled(background);
    await harness.stop();
  }
  return obs;
}

/** Runs a scenario; on failure it is run once more and the second outcome decides (docs/04 section 8). */
export async function runChaosScenario(
  id: ChaosId,
  env: ChaosEnv,
  deps: ChaosDeps,
  settings: ChaosSettings,
): Promise<ChaosResult> {
  let checks: ChaosCheck[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!(await waitReady(env.apiUrl, 90_000))) {
      checks = [
        check('stack saudável antes do cenário', false, '/readyz não respondeu 200 em 90 s'),
      ];
    } else {
      const obs = await observeScenario(id, env, deps, settings);
      checks = evaluateChaos(id, obs);
    }
    if (checks.every((c) => c.ok)) return { id, passed: true, attempts: attempt, checks };
    deps.log?.(
      `[${id}] falhou na tentativa ${attempt}: ${checks
        .filter((c) => !c.ok)
        .map((c) => c.name)
        .join('; ')}`,
    );
  }
  return { id, passed: false, attempts: 2, checks };
}

/** Markdown summary of the chaos run (written next to the benchmark report). */
export function renderChaosReport(
  results: readonly ChaosResult[],
  generatedAt: string,
  s: ChaosSettings,
): string {
  const lines: string[] = [];
  lines.push('# Relatório de caos');
  lines.push('');
  lines.push(
    `Gerado em ${generatedAt}. Parâmetros: ${s.clients} clientes SSE, ${s.writesPerSecond} escritas/s, ${s.durationSeconds} s, falha em t=${s.failAtSeconds} s, acomodação de ${s.settleSeconds} s.`,
  );
  lines.push('');
  for (const r of results) {
    lines.push(
      `## ${r.id}: ${r.passed ? 'PASS' : 'FAIL'} (${r.attempts} tentativa${r.attempts > 1 ? 's' : ''})`,
    );
    lines.push('');
    lines.push('| Verificação | Resultado | Detalhe |');
    lines.push('| --- | --- | --- |');
    for (const c of r.checks) {
      const esc = (t: string): string => t.replace(/\|/g, '\\|');
      lines.push(`| ${esc(c.name)} | ${c.ok ? 'ok' : 'falhou'} | ${esc(c.detail)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
