/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        events.spec.ts
 * @description End-to-end tests of the events mode: delivery latency and duplicate events.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { createTicket, publishRaw, uniqueTitle } from '../support/api.js';

async function openEvents(page: Page): Promise<void> {
  await page.goto('/events');
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'open');
}

const rowsWithTitle = (page: Page, title: string) =>
  page.getByTestId('ticket-row').filter({ hasText: title });

test('E2E-001: a ticket created while /events is open appears in less than 1 s', async ({
  page,
}) => {
  await openEvents(page);

  const title = uniqueTitle('E2E-001');
  const started = Date.now();
  await createTicket(title);
  await expect(rowsWithTitle(page, title)).toHaveCount(1, { timeout: 1_000 });
  const elapsed = Date.now() - started;

  test.info().annotations.push({ type: 'measured', description: `${elapsed} ms (limit 1000 ms)` });
  expect(elapsed).toBeLessThan(1_000);
});

test('E2E-003: the same event delivered several times produces a single row', async ({ page }) => {
  await openEvents(page);

  const title = uniqueTitle('E2E-003');
  const ticket = await createTicket(title);
  await expect(rowsWithTitle(page, title)).toHaveCount(1);

  // Publish the very same event twice more, directly on Redis (docs/04, 4.4).
  const event = {
    id: ticket.changeSeq,
    type: 'ticket.created',
    ticket,
    emittedAt: Date.now(),
  };
  await publishRaw(event);
  await publishRaw(event);

  await page.waitForTimeout(1_500);
  await expect(rowsWithTitle(page, title)).toHaveCount(1);
});
