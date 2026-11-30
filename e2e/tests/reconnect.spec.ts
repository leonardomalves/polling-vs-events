/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        reconnect.spec.ts
 * @description End-to-end test of RF-003: a real 10 s network failure and the replay by Last-Event-ID.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { createTicket, uniqueTitle } from '../support/api.js';
import { startFlakyProxy, type FlakyProxy } from '../support/flakyProxy.js';

const PROXY_PORT = Number(process.env['E2E_PROXY_PORT'] ?? 3129);

// The browser goes through the flaky proxy. Chrome bypasses the proxy for loopback hosts unless
// told otherwise, and the lab runs on localhost.
test.use({
  launchOptions: {
    proxy: { server: `http://127.0.0.1:${PROXY_PORT}` },
    args: ['--proxy-bypass-list=<-loopback>'],
  },
});

let proxy: FlakyProxy;
test.beforeAll(async () => {
  proxy = await startFlakyProxy(PROXY_PORT);
});
test.afterAll(async () => {
  await proxy.stop();
});

const rowsWithTitle = (page: Page, title: string) =>
  page.getByTestId('ticket-row').filter({ hasText: title });

test('E2E-002: tickets created during a 10 s network failure appear once, by replay', async ({
  page,
}) => {
  await page.goto('/events');
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'open');
  const snapshotsBefore = Number(await page.getByTestId('request-count-snapshot').textContent());

  proxy.cut();
  await expect(page.getByTestId('connection-status')).not.toHaveAttribute('data-state', 'open', {
    timeout: 5_000,
  });

  // Created from Node, outside the broken network of the browser.
  const titles = [uniqueTitle('E2E-002 a'), uniqueTitle('E2E-002 b'), uniqueTitle('E2E-002 c')];
  for (const t of titles) await createTicket(t);

  await page.waitForTimeout(10_000);
  for (const t of titles) await expect(rowsWithTitle(page, t)).toHaveCount(0);

  proxy.restore();
  for (const t of titles) {
    await expect(rowsWithTitle(page, t)).toHaveCount(1, { timeout: 20_000 });
  }
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'open');
  // No duplicates after the replay overlap.
  for (const t of titles) await expect(rowsWithTitle(page, t)).toHaveCount(1);

  // Replay, not reset: the snapshot was not loaded again.
  const snapshotsAfter = Number(await page.getByTestId('request-count-snapshot').textContent());
  test.info().annotations.push({
    type: 'measured',
    description: `snapshot requests ${snapshotsBefore} -> ${snapshotsAfter}`,
  });
  expect(snapshotsAfter).toBe(snapshotsBefore);
});
