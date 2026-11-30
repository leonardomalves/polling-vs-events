/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.ts
 * @description Benchmark configuration from environment variables (docs/03 sections 8.3 and 8.4) with objective validation.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export type BenchMode = 'polling' | 'events';
export type BenchProfile = 'full' | 'ci';
export type BenchScenario = 'bench' | 'chaos';

export interface BenchConfig {
  clients: number;
  writesPerSecond: number;
  pollIntervalMs: number;
  /** Configured minimum ramp; the effective one is `rampSecondsEffective`. */
  rampSeconds: number;
  warmupSeconds: number;
  durationSeconds: number;
  repeats: number;
  modes: BenchMode[];
  seedTickets: number;
  writeMixCreatePct: number;
  sseHarnessWorkers: number;
  resetJitterMs: number;
  profile: BenchProfile;
  scenario: BenchScenario;
  enforce: boolean;
  minReductionPct: number;
  maxP95Ms: number;
  apiUrl: string;
  databaseUrl: string;
  containerPostgres: string;
  containerApi: string;
  containerRedis: string;
  /** Container of the harness itself, sampled to apply the 85% CPU validity rule. */
  containerBench: string;
  dockerSocket: string;
  outputDir: string;
  /** max(RAMP_SECONDS, CLIENTS / 200) */
  rampSecondsEffective: number;
  /** max(WARMUP_SECONDS, effective ramp + 5) */
  warmupSecondsEffective: number;
}

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Configuração inválida:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

export type Env = Readonly<Record<string, string | undefined>>;

/** Defaults of docs/03 table 8.3 (profile `full`). */
const DEFAULTS = {
  CLIENTS: '1000',
  WRITES_PER_SECOND: '20',
  POLL_INTERVAL_MS: '2000',
  RAMP_SECONDS: '10',
  WARMUP_SECONDS: '15',
  DURATION_SECONDS: '60',
  BENCH_REPEATS: '3',
  BENCH_MODES: 'polling,events',
  BENCH_SEED_TICKETS: '200',
  WRITE_MIX_CREATE_PCT: '70',
  SSE_HARNESS_WORKERS: '4',
  RESET_JITTER_MS: '2000',
  BENCH_PROFILE: 'full',
  BENCH_SCENARIO: 'bench',
  BENCH_ENFORCE: 'false',
  BENCH_MIN_REDUCTION_PCT: '90',
  BENCH_MAX_P95_MS: '200',
  BENCH_API_URL: 'http://api:3000',
  BENCH_DATABASE_URL: 'postgres://pve_admin:pve_admin_dev@postgres:5432/pve',
  BENCH_CONTAINER_POSTGRES: 'pve-postgres',
  BENCH_CONTAINER_API: 'pve-api',
  BENCH_CONTAINER_REDIS: 'pve-redis',
  BENCH_CONTAINER_BENCH: 'pve-bench',
  BENCH_DOCKER_SOCKET: '/var/run/docker.sock',
  BENCH_OUTPUT_DIR: '/results',
} as const;

/** Overrides applied by `BENCH_PROFILE=ci` (docs/03 table 8.4). */
export const CI_PROFILE: Readonly<Record<string, string>> = {
  CLIENTS: '100',
  WRITES_PER_SECOND: '5',
  WARMUP_SECONDS: '5',
  DURATION_SECONDS: '20',
  BENCH_REPEATS: '1',
  BENCH_SEED_TICKETS: '50',
  BENCH_ENFORCE: 'true',
  BENCH_MIN_REDUCTION_PCT: '85',
  BENCH_MAX_P95_MS: '500',
};

type DefaultKey = keyof typeof DEFAULTS;

/** An empty (or whitespace-only) variable counts as not defined. */
function read(env: Env, key: string): string | undefined {
  const v = env[key];
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

/**
 * Parses and validates the benchmark configuration.
 * Precedence: explicit variable, then the `ci` profile value, then the default.
 * All problems are collected and thrown together as a {@link ConfigError}.
 */
export function loadConfig(env: Env, cpuCount: number): BenchConfig {
  const problems: string[] = [];

  const profileRaw = read(env, 'BENCH_PROFILE') ?? DEFAULTS.BENCH_PROFILE;
  let profile: BenchProfile = 'full';
  if (profileRaw === 'full' || profileRaw === 'ci') profile = profileRaw;
  else problems.push(`BENCH_PROFILE deve ser "full" ou "ci"; recebido "${profileRaw}"`);

  const raw = (key: DefaultKey): string => {
    const explicit = read(env, key);
    if (explicit !== undefined) return explicit;
    if (profile === 'ci' && CI_PROFILE[key] !== undefined) return CI_PROFILE[key];
    return DEFAULTS[key];
  };

  const int = (key: DefaultKey, min: number, max: number): number => {
    const text = raw(key);
    if (!/^-?\d+$/.test(text)) {
      problems.push(`${key} deve ser um inteiro entre ${min} e ${max}; recebido "${text}"`);
      return Number(DEFAULTS[key]);
    }
    const n = Number(text);
    if (n < min || n > max) {
      problems.push(`${key} deve estar entre ${min} e ${max}; recebido ${n}`);
    }
    return n;
  };

  const bool = (key: DefaultKey): boolean => {
    const text = raw(key);
    if (text === 'true') return true;
    if (text === 'false') return false;
    problems.push(`${key} deve ser "true" ou "false"; recebido "${text}"`);
    return false;
  };

  const oneOf = <T extends string>(key: DefaultKey, allowed: readonly T[]): T => {
    const text = raw(key);
    if ((allowed as readonly string[]).includes(text)) return text as T;
    problems.push(`${key} deve ser um de ${allowed.join(', ')}; recebido "${text}"`);
    return allowed[0] as T;
  };

  const url = (key: DefaultKey, protocols: readonly string[]): string => {
    const text = raw(key);
    try {
      const u = new URL(text);
      if (!protocols.includes(u.protocol)) throw new Error('protocol');
    } catch {
      problems.push(`${key} deve ser uma URL (${protocols.join(' ou ')}); recebido "${text}"`);
    }
    return text;
  };

  const name = (key: DefaultKey): string => raw(key);

  const maxWorkers = Math.max(1, Math.floor(cpuCount));
  // The documented default is 4; on machines with fewer CPUs it is clamped instead of failing.
  const workersExplicit = read(env, 'SSE_HARNESS_WORKERS') !== undefined;
  const workers = int('SSE_HARNESS_WORKERS', 1, maxWorkers);
  const sseHarnessWorkers = !workersExplicit && workers > maxWorkers ? maxWorkers : workers;
  if (!workersExplicit) {
    // drop the range error produced by the default value on small machines
    const idx = problems.findIndex((p) => p.startsWith('SSE_HARNESS_WORKERS'));
    if (idx >= 0) problems.splice(idx, 1);
  }

  const modesText = raw('BENCH_MODES');
  const modes: BenchMode[] = [];
  for (const m of modesText.split(',').map((s) => s.trim())) {
    if (m !== 'polling' && m !== 'events') {
      problems.push(
        `BENCH_MODES aceita só "polling" e "events" separados por vírgula; recebido "${modesText}"`,
      );
      break;
    }
    if (!modes.includes(m)) modes.push(m);
  }
  if (modes.length === 0 && !problems.some((p) => p.startsWith('BENCH_MODES'))) {
    problems.push('BENCH_MODES não pode ser vazio');
  }

  const clients = int('CLIENTS', 1, 20000);
  const rampSeconds = int('RAMP_SECONDS', 1, 600);
  const warmupSeconds = int('WARMUP_SECONDS', 5, 600);

  const rampSecondsEffective = Math.max(rampSeconds, clients / 200);
  const warmupSecondsEffective = Math.max(warmupSeconds, rampSecondsEffective + 5);

  const cfg: BenchConfig = {
    clients,
    writesPerSecond: int('WRITES_PER_SECOND', 1, 1000),
    pollIntervalMs: int('POLL_INTERVAL_MS', 250, 60000),
    rampSeconds,
    warmupSeconds,
    durationSeconds: int('DURATION_SECONDS', 10, 3600),
    repeats: int('BENCH_REPEATS', 1, 20),
    modes,
    seedTickets: int('BENCH_SEED_TICKETS', 0, 100000),
    writeMixCreatePct: int('WRITE_MIX_CREATE_PCT', 0, 100),
    sseHarnessWorkers,
    resetJitterMs: int('RESET_JITTER_MS', 0, 30000),
    profile,
    scenario: oneOf<BenchScenario>('BENCH_SCENARIO', ['bench', 'chaos']),
    enforce: bool('BENCH_ENFORCE'),
    minReductionPct: int('BENCH_MIN_REDUCTION_PCT', 0, 100),
    maxP95Ms: int('BENCH_MAX_P95_MS', 1, 60000),
    apiUrl: url('BENCH_API_URL', ['http:', 'https:']),
    databaseUrl: url('BENCH_DATABASE_URL', ['postgres:', 'postgresql:']),
    containerPostgres: name('BENCH_CONTAINER_POSTGRES'),
    containerApi: name('BENCH_CONTAINER_API'),
    containerRedis: name('BENCH_CONTAINER_REDIS'),
    containerBench: name('BENCH_CONTAINER_BENCH'),
    dockerSocket: name('BENCH_DOCKER_SOCKET'),
    outputDir: name('BENCH_OUTPUT_DIR'),
    rampSecondsEffective,
    warmupSecondsEffective,
  };

  if (problems.length > 0) throw new ConfigError(problems);
  return cfg;
}

/** Effective parameters for `report.json` (no credentials: the database URL is reduced to host and database). */
export function reportParams(cfg: BenchConfig): Record<string, string | number | boolean> {
  let database = 'n/d';
  try {
    const u = new URL(cfg.databaseUrl);
    database = `${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    // already validated; keep the placeholder
  }
  return {
    BENCH_PROFILE: cfg.profile,
    BENCH_SCENARIO: cfg.scenario,
    CLIENTS: cfg.clients,
    WRITES_PER_SECOND: cfg.writesPerSecond,
    POLL_INTERVAL_MS: cfg.pollIntervalMs,
    RAMP_SECONDS: cfg.rampSeconds,
    RAMP_SECONDS_EFFECTIVE: cfg.rampSecondsEffective,
    WARMUP_SECONDS: cfg.warmupSeconds,
    WARMUP_SECONDS_EFFECTIVE: cfg.warmupSecondsEffective,
    DURATION_SECONDS: cfg.durationSeconds,
    BENCH_REPEATS: cfg.repeats,
    BENCH_MODES: cfg.modes.join(','),
    BENCH_SEED_TICKETS: cfg.seedTickets,
    WRITE_MIX_CREATE_PCT: cfg.writeMixCreatePct,
    SSE_HARNESS_WORKERS: cfg.sseHarnessWorkers,
    RESET_JITTER_MS: cfg.resetJitterMs,
    BENCH_ENFORCE: cfg.enforce,
    BENCH_MIN_REDUCTION_PCT: cfg.minReductionPct,
    BENCH_MAX_P95_MS: cfg.maxP95Ms,
    BENCH_API_URL: cfg.apiUrl,
    BENCH_DATABASE: database,
    BENCH_CONTAINER_POSTGRES: cfg.containerPostgres,
    BENCH_CONTAINER_API: cfg.containerApi,
    BENCH_CONTAINER_REDIS: cfg.containerRedis,
  };
}
