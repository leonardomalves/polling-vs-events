/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.ts
 * @description Validates the VITE_* build variables (docs/03, section 8.2); invalid values fall back with a warning.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { parsePollingInterval, parseStrictInt } from './pollingInterval';

export interface WebConfig {
  apiBaseUrl: string;
  pollingIntervalMs: number;
  /** Collection interval of GET /metrics on the telemetry page (500 to 60000 ms). */
  telemetryIntervalMs: number;
  /** 0 disables the optional resync of the events mode. */
  eventsResyncSeconds: number;
  resetJitterMs: number;
  snapshotLimit: number;
}

export interface ParsedConfig {
  config: WebConfig;
  warnings: string[];
}

export type RawEnv = Readonly<Record<string, string | undefined>>;

export const DEFAULT_API_BASE_URL = 'http://localhost:3000';

function isBlank(raw: string | undefined): raw is undefined {
  return raw === undefined || raw.trim() === '';
}

function intInRange(
  name: string,
  raw: string | undefined,
  fallback: number,
  accept: (n: number) => boolean,
  expected: string,
  warnings: string[],
): number {
  if (isBlank(raw)) return fallback;
  const n = parseStrictInt(raw);
  if (n === null || !accept(n)) {
    warnings.push(
      `${name}=${JSON.stringify(raw)} is invalid (expected ${expected}); using ${fallback}.`,
    );
    return fallback;
  }
  return n;
}

function parseBaseUrl(raw: string | undefined, warnings: string[]): string {
  if (isBlank(raw)) return DEFAULT_API_BASE_URL;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
    return url.href.replace(/\/+$/, '');
  } catch {
    warnings.push(
      `VITE_API_BASE_URL=${JSON.stringify(raw)} is not an http(s) URL; using ${DEFAULT_API_BASE_URL}.`,
    );
    return DEFAULT_API_BASE_URL;
  }
}

export function parseWebConfig(env: RawEnv): ParsedConfig {
  const warnings: string[] = [];
  const interval = parsePollingInterval(env['VITE_POLLING_INTERVAL_MS']);
  if (interval.warning !== undefined) warnings.push(interval.warning);
  const config: WebConfig = {
    apiBaseUrl: parseBaseUrl(env['VITE_API_BASE_URL'], warnings),
    pollingIntervalMs: interval.value,
    telemetryIntervalMs: intInRange(
      'VITE_TELEMETRY_INTERVAL_MS',
      env['VITE_TELEMETRY_INTERVAL_MS'],
      2000,
      (n) => n >= 500 && n <= 60000,
      'an integer from 500 to 60000',
      warnings,
    ),
    eventsResyncSeconds: intInRange(
      'VITE_EVENTS_RESYNC_SECONDS',
      env['VITE_EVENTS_RESYNC_SECONDS'],
      0,
      (n) => n === 0 || (n >= 5 && n <= 3600),
      '0 or an integer from 5 to 3600',
      warnings,
    ),
    resetJitterMs: intInRange(
      'VITE_RESET_JITTER_MS',
      env['VITE_RESET_JITTER_MS'],
      2000,
      (n) => n <= 30000,
      'an integer from 0 to 30000',
      warnings,
    ),
    snapshotLimit: intInRange(
      'VITE_SNAPSHOT_LIMIT',
      env['VITE_SNAPSHOT_LIMIT'],
      100,
      (n) => n >= 1 && n <= 500,
      'an integer from 1 to 500',
      warnings,
    ),
  };
  return { config, warnings };
}
