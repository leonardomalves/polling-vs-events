/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        vite-env.d.ts
 * @description Types for the VITE_* variables (docs/03, section 8.2).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_POLLING_INTERVAL_MS?: string;
  readonly VITE_TELEMETRY_INTERVAL_MS?: string;
  readonly VITE_EVENTS_RESYNC_SECONDS?: string;
  readonly VITE_RESET_JITTER_MS?: string;
  readonly VITE_SNAPSHOT_LIMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
