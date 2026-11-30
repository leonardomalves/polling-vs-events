/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.test.ts
 * @description Defaults, ranges and warnings of the VITE_* variables (docs/03, section 8.2).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { parseWebConfig } from './config';

describe('parseWebConfig', () => {
  it('uses the documented defaults for an empty environment', () => {
    expect(parseWebConfig({})).toEqual({
      config: {
        apiBaseUrl: 'http://localhost:3000',
        pollingIntervalMs: 2000,
        telemetryIntervalMs: 2000,
        eventsResyncSeconds: 0,
        resetJitterMs: 2000,
        snapshotLimit: 100,
      },
      warnings: [],
    });
  });

  it('accepts valid values and trims the trailing slash of the base URL', () => {
    const { config, warnings } = parseWebConfig({
      VITE_API_BASE_URL: 'https://api.example.test:8443/',
      VITE_POLLING_INTERVAL_MS: '5000',
      VITE_TELEMETRY_INTERVAL_MS: '500',
      VITE_EVENTS_RESYNC_SECONDS: '30',
      VITE_RESET_JITTER_MS: '0',
      VITE_SNAPSHOT_LIMIT: '500',
    });
    expect(warnings).toEqual([]);
    expect(config).toEqual({
      apiBaseUrl: 'https://api.example.test:8443',
      pollingIntervalMs: 5000,
      telemetryIntervalMs: 500,
      eventsResyncSeconds: 30,
      resetJitterMs: 0,
      snapshotLimit: 500,
    });
  });

  it('falls back and warns for each invalid value', () => {
    const { config, warnings } = parseWebConfig({
      VITE_API_BASE_URL: 'ftp://x',
      VITE_POLLING_INTERVAL_MS: '100',
      VITE_TELEMETRY_INTERVAL_MS: '499',
      VITE_EVENTS_RESYNC_SECONDS: '4',
      VITE_RESET_JITTER_MS: '30001',
      VITE_SNAPSHOT_LIMIT: '0',
    });
    expect(config.apiBaseUrl).toBe('http://localhost:3000');
    expect(config.pollingIntervalMs).toBe(2000);
    expect(config.telemetryIntervalMs).toBe(2000);
    expect(config.eventsResyncSeconds).toBe(0);
    expect(config.resetJitterMs).toBe(2000);
    expect(config.snapshotLimit).toBe(100);
    expect(warnings).toHaveLength(6);
  });

  it('rejects a telemetry interval above 60000', () => {
    const { config, warnings } = parseWebConfig({ VITE_TELEMETRY_INTERVAL_MS: '60001' });
    expect(config.telemetryIntervalMs).toBe(2000);
    expect(warnings[0]).toContain('VITE_TELEMETRY_INTERVAL_MS');
  });

  it('rejects a base URL that is not a URL', () => {
    const { config, warnings } = parseWebConfig({ VITE_API_BASE_URL: 'not a url' });
    expect(config.apiBaseUrl).toBe('http://localhost:3000');
    expect(warnings[0]).toContain('VITE_API_BASE_URL');
  });
});
