/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        compare.spec.ts
 * @description E2E-007 (US-007-CA-02 and CA-03): /comparacao shows polling and events side by side; one POST creates a ticket that lights up in both panels, and the benchmark card shows the fixed numbers of the report.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { waitForRoute } from '../support/layout.js';

// the polling interval is a build-time variable of the web image (see polling.spec.ts)
const intervalMs = Number(process.env['E2E_POLL_INTERVAL_MS'] ?? 2000);

interface Reference {
  gitSha: string;
  reductionPercent: number;
  modes: Record<'polling' | 'events', { queriesPerSecond: number; deliveryP95Ms: number }>;
}

const reference = JSON.parse(
  readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../apps/web/src/features/compare/benchmark-reference.json',
    ),
    'utf8',
  ),
) as Reference;

const ptBr = (value: number, digits = 1): string =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const polling = (page: Page) => page.getByTestId('panel-polling');
const events = (page: Page) => page.getByTestId('panel-events');

const requests = async (page: Page, panel: 'polling' | 'events'): Promise<number> =>
  Number(await page.getByTestId(`panel-${panel}`).getByTestId('request-count').textContent());

test('E2E-007a: /comparacao shows the two transports side by side, each connected and loaded', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Polling × Eventos');
  await expect(
    page.getByText(/demonstração ao vivo; a medição oficial é o make bench/i),
  ).toBeVisible();
  await expect(polling(page).getByTestId('mode-badge')).toHaveText('A · POLLING');
  await expect(events(page).getByTestId('mode-badge')).toHaveText('B · EVENTOS');
  await expect(polling(page).getByTestId('connection-status')).toContainText('Consultando');
  await expect(events(page).getByTestId('connection-status')).toContainText('Conectado');
  for (const panel of [polling(page), events(page)]) {
    await expect(panel.getByTestId('stat-requests')).toBeVisible();
    await expect(panel.getByTestId('stat-delivery-p50')).toBeVisible();
    await expect(panel.getByTestId('stat-delivery-p95')).toBeVisible();
    await expect(panel.getByTestId('stat-delivery-rate')).toBeVisible();
    await expect(panel.getByTestId('ticket-table-region')).toHaveAttribute('tabindex', '0');
  }
  // the two panels sit on the same row, polling on the left
  const a = await polling(page).boundingBox();
  const b = await events(page).boundingBox();
  expect(a && b && Math.abs(a.y - b.y) < 2 && a.x < b.x).toBe(true);
});

test('E2E-007b: one ticket created for both lights up in events in under 1 s and in polling within one interval plus 1 s', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/tickets'))
      posts.push(request.url());
  });

  const created = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/tickets'),
  );
  const clickedAt = Date.now();
  await page.getByTestId('new-ticket-button').click();
  const ticket = (await (await created).json()) as { title: string };
  const rowsOf = (panel: ReturnType<typeof polling>) =>
    panel.getByTestId('ticket-row').filter({ hasText: ticket.title });

  await expect(rowsOf(events(page))).toHaveCount(1, { timeout: 1_000 });
  const eventsMs = Date.now() - clickedAt;
  await expect(rowsOf(polling(page))).toHaveCount(1, { timeout: intervalMs + 1_000 });
  const pollingMs = Date.now() - clickedAt;
  test.info().annotations.push({
    type: 'measured',
    description: `events ${eventsMs} ms (limit 1000), polling ${pollingMs} ms (limit ${intervalMs + 1000})`,
  });
  expect(eventsMs).toBeLessThan(1_000);
  expect(pollingMs).toBeLessThanOrEqual(intervalMs + 1_000);

  // each panel got the row by its own mechanism, from a single POST, and the freshly arrived row lights up
  expect(posts).toHaveLength(1);
  await expect(rowsOf(events(page)).first()).toHaveAttribute('data-fresh', 'true');
});

test('E2E-007c: the polling counter rises by itself while the events counter does not', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  // let the initial load settle (snapshot and the stream opening count as requests)
  await page.waitForTimeout(intervalMs + 500);
  const pollingBefore = await requests(page, 'polling');
  const eventsBefore = await requests(page, 'events');
  await page.waitForTimeout(intervalMs * 3);
  const pollingAfter = await requests(page, 'polling');
  const eventsAfter = await requests(page, 'events');
  test.info().annotations.push({
    type: 'measured',
    description: `polling ${pollingBefore} -> ${pollingAfter}, events ${eventsBefore} -> ${eventsAfter}`,
  });
  expect(pollingAfter - pollingBefore).toBeGreaterThanOrEqual(2);
  expect(eventsAfter).toBe(eventsBefore);
  // the highlighted KPI carries the rate of the last minute
  await expect(polling(page).getByTestId('stat-requests-value')).toContainText('req/min');
  // the page offers the accumulated chart with both series on one axis
  await expect(page.getByTestId('chart-compare-requests')).toBeVisible();
  await expect(page.getByTestId('chart-compare-requests-legend-polling')).toBeVisible();
  await expect(page.getByTestId('chart-compare-requests-legend-events')).toBeVisible();
});

test('E2E-007d: the benchmark reference card shows the numbers of the report and never moves with the live data', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  const card = page.getByTestId('benchmark-reference');
  await expect(card).toBeVisible();
  await expect(card.getByText('valores fixos do relatório, não são ao vivo')).toBeVisible();
  await expect(card.getByTestId('benchmark-queries-polling')).toHaveText(
    ptBr(reference.modes.polling.queriesPerSecond),
  );
  await expect(card.getByTestId('benchmark-queries-events')).toHaveText(
    ptBr(reference.modes.events.queriesPerSecond),
  );
  await expect(card.getByTestId('benchmark-reduction')).toContainText(
    `${ptBr(reference.reductionPercent)} %`,
  );
  await expect(card.getByTestId('benchmark-date')).toContainText(reference.gitSha.slice(0, 7));
  await expect(card.getByTestId('benchmark-date')).toContainText('30/11/2026');
  await expect(card.getByTestId('benchmark-params')).toContainText('1.000 clientes');
  await expect(card.getByTestId('benchmark-hardware')).toContainText('i7-10700F');
  await expect(card.getByTestId('benchmark-report-link')).toContainText(
    'results/example-report.md',
  );
  await expect(card).toContainText('dobra a carga');

  // the card is outside both panels and does not change while the live panels do
  await expect(polling(page).getByTestId('benchmark-reference')).toHaveCount(0);
  await expect(events(page).getByTestId('benchmark-reference')).toHaveCount(0);
  const before = await card.innerText();
  await page.waitForTimeout(intervalMs + 1_000);
  expect(await card.innerText()).toBe(before);
});

test('E2E-007e: the compare page is operable by keyboard', async ({ page }) => {
  await waitForRoute(page, '/comparacao');
  await page.getByTestId('new-ticket-button').focus();
  await expect(page.getByTestId('new-ticket-button')).toBeFocused();
  // both ticket tables are reachable with Tab and have a name
  await polling(page).getByTestId('ticket-table-region').focus();
  await expect(
    polling(page).getByRole('region', { name: /Tabela de tickets do polling/ }),
  ).toBeFocused();
  await events(page).getByTestId('ticket-table-region').focus();
  await expect(
    events(page).getByRole('region', { name: /Tabela de tickets do modo eventos/ }),
  ).toBeFocused();
});
