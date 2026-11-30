/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        polling.spec.ts
 * @description End-to-end tests of the polling mode: the request counter follows the configured interval.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test } from '@playwright/test';

// The interval is a build-time variable of the web image (VITE_POLLING_INTERVAL_MS).
// Run the suite against a build with another value and tell the test through E2E_POLL_INTERVAL_MS:
//   VITE_POLLING_INTERVAL_MS=5000 make up && E2E_POLL_INTERVAL_MS=5000 pnpm --filter @pve/e2e run test
const intervalMs = Number(process.env['E2E_POLL_INTERVAL_MS'] ?? 2000);

const pollCount = async (page: import('@playwright/test').Page): Promise<number> =>
  Number(await page.getByTestId('request-count-poll').textContent());

test(`E2E-004/005: /polling issues one request per interval (${intervalMs} ms)`, async ({
  page,
}) => {
  await page.goto('/polling');
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'polling');

  // Wait for the first poll so the measurement starts on a request boundary.
  await expect.poll(() => pollCount(page), { timeout: intervalMs * 2 + 2_000 }).toBeGreaterThan(0);
  const start = await pollCount(page);
  const t0 = Date.now();

  const windowMs = intervalMs * 4;
  await page.waitForTimeout(windowMs);
  const made = (await pollCount(page)) - start;
  const elapsed = Date.now() - t0;
  const expected = elapsed / intervalMs;

  test.info().annotations.push({
    type: 'measured',
    description: `${made} polls in ${elapsed} ms (about ${expected.toFixed(1)} expected)`,
  });
  // One request per interval, with one request of slack either way.
  expect(made).toBeGreaterThanOrEqual(Math.floor(expected) - 1);
  expect(made).toBeLessThanOrEqual(Math.ceil(expected) + 1);

  // The events mode must stay quiet by comparison (guard against a mode mix-up).
  await page.goto('/events');
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'open');
  await page.waitForTimeout(intervalMs * 2);
  await expect(page.getByTestId('request-count-poll')).toHaveText('0');
});
