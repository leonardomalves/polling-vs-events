/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        playwright.config.ts
 * @description Playwright configuration for the end-to-end suite that runs against the Compose stack.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { defineConfig } from '@playwright/test';

// E2E_BASE_URL: the web service published by Compose (default http://localhost:8090).
// E2E_CHANNEL: use an installed browser (for example "chrome") instead of the downloaded Chromium.
const channel = process.env['E2E_CHANNEL'];

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:8090',
    trace: 'retain-on-failure',
    ...(channel ? { channel } : {}),
  },
});
