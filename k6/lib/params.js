/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        params.js
 * @description Validation of the numeric test parameters read from the environment, with hard safety ranges; pure, no k6 imports.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

/** name -> [default, min, max]; every value is an integer. */
export const RANGES = {
  CLIENTS: [100, 1, 2000],
  WRITES_PER_SECOND: [10, 1, 2500],
  DURATION_SECONDS: [30, 10, 300],
  POLL_INTERVAL_MS: [2000, 500, 10000],
  RAMP_SECONDS: [10, 1, 600],
  WARMUP_SECONDS: [15, 5, 600],
  SEED_TICKETS: [50, 1, 500],
  WRITE_MIX_CREATE_PCT: [70, 0, 100],
  // 0 = automatic (see writerPlan)
  WRITE_BATCH: [0, 0, 50],
  // safety limits of the k6 process itself (the compose service sets mem_limit/cpus from the same variables)
  K6_MAX_VUS: [3000, 10, 20000],
  K6_MEM_BUDGET_MB: [1200, 128, 16384],
};

/**
 * Memory model of the k6 process, from measurements in this lab (docker stats, k6 0.54, 10 s runs):
 * 100 polling VUs ~ 90 MiB, 400 ~ 270 MiB, 1000 ~ 970 MiB; 1000 events VUs ~ 550 MiB; writer VUs ~ 2.1-2.5 MiB each
 * when the API is saturated (in-flight batches pile up: 120 VUs ~ 262 MiB, 220 ~ 563 MiB, 420 ~ 1006 MiB).
 * The figures are deliberately a little above the measurements (the conservative side).
 */
export const MEM_MODEL = { baseMb: 50, pollingVuMb: 1.2, eventsVuMb: 0.6, writerVuMb: 2.5 };

/** Little's law: VUs ~ iterations/s x latency. The latency assumed for a healthy API, in seconds. */
export const EXPECTED_WRITE_LATENCY_S = 0.05;
/** maxVUs is this many times the expected need, so a slower API still gets its rate before dropping iterations. */
export const WRITER_VU_HEADROOM = 10;

export const MODES = ['polling', 'events'];

/**
 * Reads and validates the parameters; throws one Error listing every problem.
 * `env` is a plain object (k6 `__ENV`); empty strings count as "not set".
 */
export function readParams(env) {
  const problems = [];
  const out = {};
  for (const [name, [def, min, max]] of Object.entries(RANGES)) {
    const raw = env[name];
    if (raw === undefined || raw === '') {
      out[name] = def;
      continue;
    }
    if (!/^[0-9]{1,9}$/.test(String(raw))) {
      problems.push(`${name}: esperado inteiro entre ${min} e ${max}, recebido "${raw}"`);
      continue;
    }
    const n = Number(raw);
    if (n < min || n > max) {
      problems.push(`${name}: ${n} fora da faixa permitida ${min}..${max}`);
      continue;
    }
    out[name] = n;
  }
  const mode = env.MODE;
  if (!MODES.includes(mode)) {
    problems.push(`MODE: esperado "polling" ou "events", recebido "${mode ?? ''}"`);
  }
  const apiUrl = (env.API_URL || 'http://api:3000').replace(/\/+$/, '');
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?$/.test(apiUrl)) {
    problems.push(`API_URL: esperado http(s)://host[:porta], recebido "${apiUrl}"`);
  }
  const outFile = env.OUT_FILE || '';
  if (outFile !== '' && !/^\/(results\/k6|tmp)\/[A-Za-z0-9._-]+\.json$/.test(outFile)) {
    problems.push('OUT_FILE: deve ser /results/k6/<nome>.json ou /tmp/<nome>.json');
  }
  if (problems.length > 0) {
    throw new Error(`parâmetros inválidos:\n  - ${problems.join('\n  - ')}`);
  }
  const timing = effectiveTiming(out.CLIENTS, out.RAMP_SECONDS, out.WARMUP_SECONDS);
  const writer = writerPlan(out.WRITES_PER_SECOND, out.WRITE_BATCH, out.CLIENTS, out.K6_MAX_VUS);
  const budget = out.K6_MEM_BUDGET_MB;
  const estimatedMemoryMb = estimateMemoryMb(mode, out.CLIENTS, writer.maxVUs);
  if (estimatedMemoryMb > budget) {
    const perClient = mode === 'polling' ? MEM_MODEL.pollingVuMb : MEM_MODEL.eventsVuMb;
    const fixed = MEM_MODEL.baseMb + writer.maxVUs * MEM_MODEL.writerVuMb;
    const maxClients = Math.max(0, Math.floor((budget - fixed) / perClient));
    throw new Error(
      `memória estimada do k6 (${Math.round(estimatedMemoryMb)} MiB: ${out.CLIENTS} clientes + até ${writer.maxVUs} VUs de escrita) ` +
        `passa do orçamento de ${budget} MiB (K6_MEM_BUDGET_MB). Reduza CLIENTS (cerca de ${maxClients} cabem com esta taxa) ` +
        'ou WRITES_PER_SECOND, ou aumente K6_MEM_LIMIT e K6_MEM_BUDGET_MB se a máquina tiver memória livre.',
    );
  }
  return {
    writer,
    estimatedMemoryMb,
    memBudgetMb: budget,
    maxVus: out.K6_MAX_VUS,
    mode,
    apiUrl,
    outFile,
    clients: out.CLIENTS,
    writesPerSecond: out.WRITES_PER_SECOND,
    durationSeconds: out.DURATION_SECONDS,
    pollIntervalMs: out.POLL_INTERVAL_MS,
    rampSeconds: out.RAMP_SECONDS,
    warmupSeconds: out.WARMUP_SECONDS,
    seedTickets: out.SEED_TICKETS,
    createPct: out.WRITE_MIX_CREATE_PCT,
    rampEffective: timing.ramp,
    warmupEffective: timing.warmup,
    totalSeconds: timing.warmup + out.DURATION_SECONDS,
  };
}

/** docs/03 section 8.3: ramp = max(RAMP, CLIENTS/200); warmup = max(WARMUP, ramp + 5); rounded up to whole seconds. */
export function effectiveTiming(clients, ramp, warmup) {
  const rampEff = Math.ceil(Math.max(ramp, clients / 200));
  const warmupEff = Math.ceil(Math.max(warmup, rampEff + 5));
  return { ramp: rampEff, warmup: warmupEff };
}

/**
 * Writer scenario sizing. Writes are sent in batches of `batch` concurrent requests per iteration when the rate is
 * high, with `rate` iterations per `batch` seconds, so the mean write rate is exactly WRITES_PER_SECOND.
 * VUs follow Little's law (iterations/s x latency); the pool is capped by K6_MAX_VUS minus the client VUs.
 */
export function writerPlan(rate, batchEnv, clients, maxVus) {
  const batch = batchEnv > 0 ? batchEnv : rate <= 200 ? 1 : Math.min(25, Math.ceil(rate / 200));
  const iterPerSecond = rate / batch;
  const preAllocatedVUs = Math.max(10, Math.ceil(iterPerSecond * EXPECTED_WRITE_LATENCY_S));
  const wanted = Math.max(
    preAllocatedVUs,
    50,
    Math.ceil(iterPerSecond * EXPECTED_WRITE_LATENCY_S * WRITER_VU_HEADROOM),
  );
  const room = maxVus - clients;
  if (room < preAllocatedVUs) {
    throw new Error(
      `VUs insuficientes: ${clients} clientes + ${preAllocatedVUs} VUs de escrita passam de K6_MAX_VUS=${maxVus}. Reduza CLIENTS ou WRITES_PER_SECOND.`,
    );
  }
  return {
    batch,
    iterations: rate,
    timeUnitSeconds: batch,
    preAllocatedVUs,
    maxVUs: Math.min(wanted, room),
  };
}

export function estimateMemoryMb(mode, clients, writerMaxVus) {
  const perClient = mode === 'polling' ? MEM_MODEL.pollingVuMb : MEM_MODEL.eventsVuMb;
  return MEM_MODEL.baseMb + clients * perClient + writerMaxVus * MEM_MODEL.writerVuMb;
}
