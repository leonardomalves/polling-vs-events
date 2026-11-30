/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        preflight.test.ts
 * @description UT-063: preflight messages for a missing prerequisite and the exit code 2.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { EXIT_PREREQUISITE, formatPreflight, runPreflight } from '../../src/preflight.js';
import type { PreflightChecks } from '../../src/preflight.js';

const cfg = {
  apiUrl: 'http://api:3000/',
  dockerSocket: '/var/run/docker.sock',
  outputDir: '/results',
  containerPostgres: 'pve-postgres',
  containerApi: 'pve-api',
  containerRedis: 'pve-redis',
};

const ok = async (): Promise<void> => undefined;
const allOk: PreflightChecks = {
  api: ok,
  postgres: ok,
  docker: ok,
  containers: ok,
  k6: ok,
  output: ok,
};

describe('UT-063 preflight', () => {
  it('exit code for a missing prerequisite is 2', () => {
    expect(EXIT_PREREQUISITE).toBe(2);
  });

  it('no problems when every check passes', async () => {
    expect(await runPreflight(cfg, allOk)).toEqual([]);
  });

  it('API down: objective message naming the URL and the remedy', async () => {
    const problems = await runPreflight(cfg, {
      ...allOk,
      api: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.id).toBe('api');
    expect(problems[0]?.message).toContain('http://api:3000/readyz');
    expect(problems[0]?.message).toContain('ECONNREFUSED');
    expect(problems[0]?.message).toContain('make up');
  });

  it('Postgres failure names the env var and the container', async () => {
    const problems = await runPreflight(cfg, {
      ...allOk,
      postgres: async () => {
        throw new Error('password authentication failed');
      },
    });
    expect(problems[0]?.message).toContain('BENCH_DATABASE_URL');
    expect(problems[0]?.message).toContain('pve-postgres');
  });

  it('Docker socket failure skips the container check and names the socket', async () => {
    let containersCalled = false;
    const problems = await runPreflight(cfg, {
      ...allOk,
      docker: async () => {
        throw new Error('ENOENT');
      },
      containers: async () => {
        containersCalled = true;
      },
    });
    expect(containersCalled).toBe(false);
    expect(problems.map((p) => p.id)).toEqual(['docker']);
    expect(problems[0]?.message).toContain('/var/run/docker.sock');
  });

  it('missing container, k6 and output are reported; k6 can be skipped (chaos)', async () => {
    const fail = (m: string) => async (): Promise<void> => {
      throw new Error(m);
    };
    const checks = {
      ...allOk,
      containers: fail('contêiner pve-redis não encontrado'),
      k6: fail('ENOENT'),
      output: fail('EACCES'),
    };
    const all = await runPreflight(cfg, checks);
    expect(all.map((p) => p.id)).toEqual(['container', 'k6', 'output']);
    expect(all[0]?.message).toContain('BENCH_CONTAINER_POSTGRES');
    expect(all[2]?.message).toContain('/results');
    const noK6 = await runPreflight(cfg, checks, { needK6: false });
    expect(noK6.map((p) => p.id)).toEqual(['container', 'output']);
  });

  it('formats one ERRO line per problem for stderr', () => {
    const text = formatPreflight([
      { id: 'api', message: 'a API não está pronta' },
      { id: 'k6', message: 'k6 ausente' },
    ]);
    expect(text).toBe('ERRO: a API não está pronta\nERRO: k6 ausente');
  });

  it('non-Error rejections are converted to text', async () => {
    const problems = await runPreflight(cfg, {
      ...allOk,
      api: async () => Promise.reject('boom'),
    });
    expect(problems[0]?.message).toContain('boom');
  });
});
