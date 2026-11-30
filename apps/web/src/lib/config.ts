/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        config.ts
 * @description Reads the VITE_* build variables once and logs a console warning for each rejected value.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { parseWebConfig, type RawEnv, type WebConfig } from '../domain/config';

export function loadConfig(env: RawEnv): WebConfig {
  const { config, warnings } = parseWebConfig(env);
  for (const warning of warnings) console.warn(`[pve-web] ${warning}`);
  return config;
}

export const config: WebConfig = loadConfig({
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
  VITE_POLLING_INTERVAL_MS: import.meta.env.VITE_POLLING_INTERVAL_MS,
  VITE_TELEMETRY_INTERVAL_MS: import.meta.env.VITE_TELEMETRY_INTERVAL_MS,
  VITE_EVENTS_RESYNC_SECONDS: import.meta.env.VITE_EVENTS_RESYNC_SECONDS,
  VITE_RESET_JITTER_MS: import.meta.env.VITE_RESET_JITTER_MS,
  VITE_SNAPSHOT_LIMIT: import.meta.env.VITE_SNAPSHOT_LIMIT,
});
