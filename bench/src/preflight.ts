/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        preflight.ts
 * @description Orchestrator preflight: API, Postgres, Docker socket, containers, k6 and output directory; objective messages (US-001-CA-02).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { execFile } from 'node:child_process';
import { access, constants, mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { BenchConfig } from './config.js';
import { getText, trimBase } from './http.js';
import { DockerClient } from './samplers/dockerStats.js';
import { PgAdmin } from './samplers/pgStats.js';

/** Exit code for a missing prerequisite (docs/03 section 9.6). */
export const EXIT_PREREQUISITE = 2;

export interface PreflightProblem {
  id: 'api' | 'postgres' | 'docker' | 'container' | 'k6' | 'output';
  message: string;
}

export interface PreflightChecks {
  api(): Promise<void>;
  postgres(): Promise<void>;
  docker(): Promise<void>;
  containers(): Promise<void>;
  k6(): Promise<void>;
  output(): Promise<void>;
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Runs every check and returns the list of problems with the message the operator should read (empty = ready). */
export async function runPreflight(
  cfg: Pick<
    BenchConfig,
    | 'apiUrl'
    | 'dockerSocket'
    | 'outputDir'
    | 'containerPostgres'
    | 'containerApi'
    | 'containerRedis'
  >,
  checks: PreflightChecks,
  options: { needK6: boolean } = { needK6: true },
): Promise<PreflightProblem[]> {
  const problems: PreflightProblem[] = [];
  const attempt = async (
    id: PreflightProblem['id'],
    fn: () => Promise<void>,
    message: (why: string) => string,
  ): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      problems.push({ id, message: message(reason(err)) });
    }
  };

  await attempt(
    'api',
    checks.api,
    (why) =>
      `a API não está pronta em ${trimBase(cfg.apiUrl)}/readyz (${why}). Suba a stack com "make up" e confirme que o serviço api está saudável.`,
  );
  await attempt(
    'postgres',
    checks.postgres,
    (why) =>
      `não foi possível usar o Postgres com o papel administrativo (${why}). Confirme BENCH_DATABASE_URL e que o contêiner ${cfg.containerPostgres} está saudável.`,
  );
  await attempt(
    'docker',
    checks.docker,
    (why) =>
      `não foi possível ler o Docker Engine pelo socket ${cfg.dockerSocket} (${why}). O serviço bench precisa de /var/run/docker.sock montado e legível.`,
  );
  // containers are only checked after the socket works
  if (!problems.some((p) => p.id === 'docker')) {
    await attempt(
      'container',
      checks.containers,
      (why) =>
        `${why}. Confirme os nomes em BENCH_CONTAINER_POSTGRES/API/REDIS (padrões ${cfg.containerPostgres}, ${cfg.containerApi}, ${cfg.containerRedis}) e que a stack está no ar.`,
    );
  }
  if (options.needK6) {
    await attempt(
      'k6',
      checks.k6,
      (why) =>
        `o binário k6 não foi encontrado ou não executa (${why}). A imagem do bench o traz em /usr/bin/k6; fora do contêiner, instale o k6.`,
    );
  }
  await attempt(
    'output',
    checks.output,
    (why) =>
      `não é possível escrever em ${cfg.outputDir} (${why}). Confirme o volume ../results:/results.`,
  );
  return problems;
}

/** Text printed on stderr when the preflight fails. */
export function formatPreflight(problems: readonly PreflightProblem[]): string {
  return problems.map((p) => `ERRO: ${p.message}`).join('\n');
}

const execFileAsync = promisify(execFile);

/** Real checks used by the orchestrator. */
export function realChecks(cfg: BenchConfig): PreflightChecks {
  return {
    async api() {
      const { status } = await getText(`${trimBase(cfg.apiUrl)}/readyz`, { timeoutMs: 5000 });
      if (status !== 200) throw new Error(`HTTP ${status}`);
    },
    async postgres() {
      const admin = new PgAdmin(cfg.databaseUrl);
      try {
        await admin.connect();
        await admin.assertPgStatStatements();
      } finally {
        await admin.close().catch(() => undefined);
      }
    },
    async docker() {
      const docker = new DockerClient(cfg.dockerSocket);
      try {
        await docker.version();
      } finally {
        await docker.close().catch(() => undefined);
      }
    },
    async containers() {
      const docker = new DockerClient(cfg.dockerSocket);
      try {
        const names = [cfg.containerPostgres, cfg.containerApi, cfg.containerRedis];
        for (const n of names) {
          if (!(await docker.exists(n))) throw new Error(`contêiner ${n} não encontrado`);
        }
      } finally {
        await docker.close().catch(() => undefined);
      }
    },
    async k6() {
      await execFileAsync('k6', ['version'], { timeout: 10_000 });
    },
    async output() {
      await mkdir(cfg.outputDir, { recursive: true });
      await access(cfg.outputDir, constants.W_OK);
    },
  };
}
