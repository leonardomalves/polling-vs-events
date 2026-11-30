/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        pollingInterval.ts
 * @description Parses VITE_POLLING_INTERVAL_MS; accepted range 250..60000, anything else falls back to 2000 (US-004).
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const DEFAULT_POLLING_INTERVAL_MS = 2000;
export const MIN_POLLING_INTERVAL_MS = 250;
export const MAX_POLLING_INTERVAL_MS = 60000;

export interface PollingIntervalResult {
  value: number;
  /** Present when the raw value was set but rejected; the caller logs it. */
  warning?: string;
}

/** Strict integer parse: digits only, so "5e3", "2000ms" and "" are not silently accepted. */
export function parseStrictInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,9}$/.test(trimmed)) return null;
  return Number(trimmed);
}

export function parsePollingInterval(raw: string | undefined): PollingIntervalResult {
  if (raw === undefined || raw.trim() === '') return { value: DEFAULT_POLLING_INTERVAL_MS };
  const parsed = parseStrictInt(raw);
  if (parsed === null || parsed < MIN_POLLING_INTERVAL_MS || parsed > MAX_POLLING_INTERVAL_MS) {
    return {
      value: DEFAULT_POLLING_INTERVAL_MS,
      warning:
        `VITE_POLLING_INTERVAL_MS=${JSON.stringify(raw)} is invalid ` +
        `(expected an integer from ${MIN_POLLING_INTERVAL_MS} to ${MAX_POLLING_INTERVAL_MS}); ` +
        `using ${DEFAULT_POLLING_INTERVAL_MS} ms.`,
    };
  }
  return { value: parsed };
}
