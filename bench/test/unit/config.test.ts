/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.test.ts
 * @description Benchmark configuration: defaults (8.3), ci profile (8.4), empty means undefined, validation messages.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, reportParams } from '../../src/config.js';

describe('bench config', () => {
  it('uses the defaults of docs/03 table 8.3', () => {
    const c = loadConfig({}, 8);
    expect(c).toMatchObject({
      clients: 1000,
      writesPerSecond: 20,
      pollIntervalMs: 2000,
      rampSeconds: 10,
      warmupSeconds: 15,
      durationSeconds: 60,
      repeats: 3,
      modes: ['polling', 'events'],
      seedTickets: 200,
      writeMixCreatePct: 70,
      sseHarnessWorkers: 4,
      resetJitterMs: 2000,
      profile: 'full',
      scenario: 'bench',
      enforce: false,
      minReductionPct: 90,
      maxP95Ms: 200,
      apiUrl: 'http://api:3000',
      containerPostgres: 'pve-postgres',
      dockerSocket: '/var/run/docker.sock',
      outputDir: '/results',
    });
  });

  it('effective ramp and warmup: max(RAMP, CLIENTS/200) and max(WARMUP, ramp + 5)', () => {
    const c = loadConfig({ CLIENTS: '5000' }, 8);
    expect(c.rampSecondsEffective).toBe(25);
    expect(c.warmupSecondsEffective).toBe(30);
    const d = loadConfig({}, 8);
    expect(d.rampSecondsEffective).toBe(10);
    expect(d.warmupSecondsEffective).toBe(15);
  });

  it('an empty variable counts as not defined', () => {
    const c = loadConfig({ CLIENTS: '', WRITES_PER_SECOND: '  ', BENCH_ENFORCE: '' }, 8);
    expect(c.clients).toBe(1000);
    expect(c.writesPerSecond).toBe(20);
    expect(c.enforce).toBe(false);
  });

  it('profile ci applies the reduced values and explicit variables win', () => {
    const c = loadConfig({ BENCH_PROFILE: 'ci' }, 8);
    expect(c).toMatchObject({
      clients: 100,
      writesPerSecond: 5,
      warmupSeconds: 5,
      durationSeconds: 20,
      repeats: 1,
      seedTickets: 50,
      enforce: true,
      minReductionPct: 85,
      maxP95Ms: 500,
    });
    const o = loadConfig({ BENCH_PROFILE: 'ci', CLIENTS: '250', BENCH_ENFORCE: 'false' }, 8);
    expect(o.clients).toBe(250);
    expect(o.enforce).toBe(false);
  });

  it('reports every problem with an objective message', () => {
    try {
      loadConfig(
        {
          CLIENTS: '0',
          WRITES_PER_SECOND: 'abc',
          POLL_INTERVAL_MS: '100',
          BENCH_MODES: 'polling,sse',
          BENCH_ENFORCE: 'yes',
          BENCH_SCENARIO: 'x',
          BENCH_PROFILE: 'huge',
          BENCH_API_URL: 'not a url',
          BENCH_DATABASE_URL: 'http://db',
        },
        8,
      );
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const p = (err as ConfigError).problems.join('\n');
      expect(p).toContain('CLIENTS deve estar entre 1 e 20000; recebido 0');
      expect(p).toContain('WRITES_PER_SECOND deve ser um inteiro');
      expect(p).toContain('POLL_INTERVAL_MS deve estar entre 250 e 60000');
      expect(p).toContain('BENCH_MODES aceita só');
      expect(p).toContain('BENCH_ENFORCE deve ser "true" ou "false"');
      expect(p).toContain('BENCH_SCENARIO deve ser um de bench, chaos');
      expect(p).toContain('BENCH_PROFILE deve ser "full" ou "ci"');
      expect(p).toContain('BENCH_API_URL deve ser uma URL');
      expect(p).toContain('BENCH_DATABASE_URL deve ser uma URL');
    }
  });

  it('SSE_HARNESS_WORKERS: default clamps to the CPU count, explicit out of range fails', () => {
    expect(loadConfig({}, 2).sseHarnessWorkers).toBe(2);
    expect(loadConfig({ SSE_HARNESS_WORKERS: '3' }, 8).sseHarnessWorkers).toBe(3);
    expect(() => loadConfig({ SSE_HARNESS_WORKERS: '9' }, 8)).toThrow(/SSE_HARNESS_WORKERS/);
  });

  it('BENCH_MODES accepts a single mode and rejects an empty list after trimming', () => {
    expect(loadConfig({ BENCH_MODES: 'events' }, 8).modes).toEqual(['events']);
    expect(loadConfig({ BENCH_MODES: 'events, events' }, 8).modes).toEqual(['events']);
    expect(() => loadConfig({ BENCH_MODES: ',' }, 8)).toThrow(ConfigError);
  });

  it('reportParams has no credentials', () => {
    const params = reportParams(loadConfig({}, 8));
    expect(JSON.stringify(params)).not.toContain('pve_admin');
    expect(params['BENCH_DATABASE']).toBe('postgres:5432/pve');
    expect(params['CLIENTS']).toBe(1000);
  });
});
