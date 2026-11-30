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
  WRITES_PER_SECOND: [10, 1, 100],
  DURATION_SECONDS: [30, 10, 300],
  POLL_INTERVAL_MS: [2000, 500, 10000],
  RAMP_SECONDS: [10, 1, 600],
  WARMUP_SECONDS: [15, 5, 600],
  SEED_TICKETS: [50, 1, 500],
  WRITE_MIX_CREATE_PCT: [70, 0, 100],
};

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
  return {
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
