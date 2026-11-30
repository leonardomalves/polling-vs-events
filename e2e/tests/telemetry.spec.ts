/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.spec.ts
 * @description Telemetry journeys (E2E-TEL-001 to 007) over the reorganised page: seven KPIs, the event flow, four charts on one axis and a tabbed details panel.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { createTicket, uniqueTitle } from '../support/api.js';
import { openTelemetryTab } from '../support/layout.js';
import { readNumber, showChart } from '../support/telemetry.js';

// data-testid changes of the redesign (everything else keeps its id):
//  - KPIs: the seven of the strip are db-reads, http-rps, sse-lag-p95, error-rate, sse-clients, fanout (new)
//    and cpu. Gone from the tiles: db-writes, events-published, events-received, http-p95, db-p95,
//    replay-fill, memory, pool-waiting; their readings moved into the details tabs (detail-<id>) and the
//    event flow (flow-<step>-value).
//  - Charts: db, http, latency and cpu are the four of the main grid (db and http now stack the series by
//    kind); events, saturation, memory, latency-dist and http-errors live in the details tabs, so a spec
//    opens the tab first with showChart(). chart-sse-clients and chart-memory were dropped (the memory
//    reading is the detail-memory row of the saturation tab).
//  - health-banner and health-label are now the pill of the header; health-reasons is in attention-strip.
const KPI_IDS = [
  'db-reads',
  'http-rps',
  'sse-lag-p95',
  'error-rate',
  'sse-clients',
  'fanout',
  'cpu',
] as const;

const GRID_CHART_IDS = ['db', 'http', 'latency', 'cpu'] as const;
const TAB_CHART_IDS = ['latency-dist', 'http-errors', 'saturation', 'events'] as const;

async function waitForHealth(page: Page): Promise<void> {
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
}

test('E2E-TEL-001: / opens /comparacao and the nav leads to /telemetry with the health pill', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/comparacao$/);
  await expect(page.getByTestId('page-compare')).toBeVisible();
  await expect(page.getByTestId('nav-comparacao')).toHaveAttribute('aria-current', 'page');
  await page.getByTestId('nav-telemetry').click();
  await expect(page).toHaveURL(/\/telemetry$/);
  await expect(page.getByTestId('telemetry-page')).toBeVisible();
  await expect(page.getByTestId('nav-telemetry')).toHaveAttribute('aria-current', 'page');
  // the pill leaves "Sem dados" once the first scrapes are in
  await waitForHealth(page);
  await expect(page.getByTestId('telemetry-freshness')).toContainText('Última coleta há');
  // unknown paths also land on the home page
  await page.goto('/nao-existe');
  await expect(page).toHaveURL(/\/comparacao$/);
});

test('E2E-TEL-002: seven KPIs in reading order, the event flow, four charts and the tabbed charts draw SVG', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  for (const id of KPI_IDS) {
    await expect(page.getByTestId(`stat-${id}`), id).toBeVisible();
  }
  // the removed scoreboards are really gone
  await expect(page.getByTestId('stat-event-loop')).toHaveCount(0);
  await expect(page.getByTestId('stat-replay-floor')).toHaveCount(0);
  await expect
    .poll(
      async () => {
        let withValue = 0;
        for (const id of KPI_IDS) {
          const text = (await page.getByTestId(`stat-${id}-value`).textContent()) ?? '';
          if (text !== '' && !text.includes('sem dados') && !text.includes('desatualizado')) {
            withValue++;
          }
        }
        return withValue;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(4);

  await expect(page.getByTestId('event-flow')).toBeVisible();
  for (const step of ['post', 'publish', 'gateway', 'sse']) {
    await expect(page.getByTestId(`flow-${step}`), step).toBeVisible();
  }

  for (const id of GRID_CHART_IDS) {
    await expect(page.getByTestId(`chart-${id}`), id).toBeVisible();
    await expect(page.getByTestId(`chart-${id}-svg`), id).toBeVisible();
  }
  for (const id of TAB_CHART_IDS) {
    await showChart(page, id);
    // the distribution is bars; the 5xx share has no value without API traffic in the last minute, and
    // then the chart says so instead of drawing a zero
    if (id === 'latency-dist') continue;
    if (id === 'http-errors') {
      await expect(page.getByTestId('chart-http-errors-plot')).toBeVisible();
      continue;
    }
    await expect(page.getByTestId(`chart-${id}-svg`), id).toBeVisible();
  }
});

test('E2E-TEL-003: creating tickets through the API raises the writes of the event flow', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await waitForHealth(page);

  // writes per second are measured between two scrapes, so keep writing for a few intervals
  let writing = true;
  const writer = (async () => {
    for (let i = 0; writing && i < 40; i++) {
      await createTicket(uniqueTitle('telemetry e2e'));
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  })();
  try {
    await expect
      .poll(
        async () => {
          const writes = readNumber(await page.getByTestId('flow-post-value').textContent());
          const published = readNumber(await page.getByTestId('flow-publish-value').textContent());
          return Math.max(
            Number.isNaN(writes) ? 0 : writes,
            Number.isNaN(published) ? 0 : published,
          );
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);
  } finally {
    writing = false;
    await writer;
  }
});

test('E2E-TEL-004: every chart has a table alternative with the same series', async ({ page }) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  const toggle = page.getByTestId('chart-db-table-toggle');
  await expect(toggle).toHaveText('Ver como tabela');
  await toggle.click();
  const table = page.getByTestId('chart-db-table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveText([
    'Horário',
    'Snapshot',
    'Polling',
    'Escrita',
    'Outros',
  ]);
  await expect(table.getByRole('row')).not.toHaveCount(1); // header plus at least one reading
  await expect(page.getByTestId('chart-db-svg')).toHaveCount(0);
  await expect(toggle).toHaveText('Ver como gráfico');
  await toggle.click();
  await expect(page.getByTestId('chart-db-svg')).toBeVisible();

  // a chart of a tab has its table too
  await showChart(page, 'events');
  await page.getByTestId('chart-events-table-toggle').click();
  await expect(page.getByTestId('chart-events-table').getByRole('columnheader')).toHaveText([
    'Horário',
    'Publicados',
    'Recebidos',
    'Frames',
  ]);
});

test('E2E-TEL-005: the time window can be changed and the collection paused', async ({ page }) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  await expect(page.getByTestId('range-5m')).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['1m', '15m', '5m'] as const) {
    await page.getByTestId(`range-${id}`).click();
    await expect(page.getByTestId(`range-${id}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('chart-db-svg')).toBeVisible();
  }

  await page.getByTestId('telemetry-pause').click();
  await expect(page.getByTestId('telemetry-freshness')).toHaveText('Coleta pausada');
  // a paused collection is said in the attention strip and is not a failure
  await expect(page.getByTestId('health-reasons')).toContainText('Coleta pausada');
  await page.getByTestId('telemetry-pause').click();
  await expect(page.getByTestId('telemetry-freshness')).toContainText('Última coleta há');
});

test('E2E-TEL-006: the chart tooltip opens from the keyboard', async ({ page }) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  const focus = page.getByTestId('chart-db-focus');
  await focus.focus();
  await expect(page.getByTestId('chart-db-tooltip')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('chart-db-tooltip')).toContainText('Snapshot');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('chart-db-tooltip')).toHaveCount(0);

  // the latency chart keeps the p50 of the HTTP responses in the tooltip, beside the SLO lines
  await page.getByTestId('chart-latency-focus').focus();
  await expect(page.getByTestId('chart-latency-tooltip')).toContainText('HTTP p50');
});

test('E2E-TEL-007: /polling and /events keep working and show the delivery KPIs', async ({
  page,
}) => {
  for (const mode of ['polling', 'events'] as const) {
    await page.goto(`/${mode}`);
    await expect(page.getByTestId(`page-${mode}`)).toBeVisible();
    await expect(page.getByTestId('delivery-scoreboard')).toBeVisible();
    await expect(page.getByTestId('stat-delivery-p95')).toBeVisible();
    await expect(page.getByTestId('stat-requests')).toBeVisible();
    // the counter never includes /metrics scrapes (the session scrapes in the background, apart from the panel)
    await expect(page.getByTestId('request-count-metrics')).toHaveCount(0);
  }
});

test('E2E-TEL-008: the tabs of the details panel switch by click and by keyboard', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  await expect(page.getByTestId('details-latency')).toHaveAttribute('aria-selected', 'true');
  await openTelemetryTab(page, 'errors');
  await expect(page.getByTestId('detail-error-rate')).toBeVisible();
  await page.getByTestId('details-errors').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('details-saturation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('detail-replay-fill')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('details-events')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('detail-replay-slo')).toBeVisible();
});

test('E2E-TEL-009: drops accumulated since the API started never degrade the health; only a drop in the last minute does', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await waitForHealth(page);
  // whatever the API accumulated before (for example after a network-failure test), the reasons never cite it
  await expect(page.getByTestId('attention-strip')).not.toContainText(/derrubad/);
  await openTelemetryTab(page, 'errors');
  await expect(page.getByTestId('detail-dropped')).toBeVisible();
  // the last minute has no drop, whatever the API accumulated before
  await expect(page.getByTestId('detail-dropped')).toHaveText('0');
  await expect(page.getByTestId('detail-rejected')).toHaveText('0');
  await expect(page.getByTestId('detail-rejected-total')).toHaveText(/^\d+$/);
  // the total is informative only
  await expect(page.getByTestId('detail-dropped-total')).toHaveText(/^\d+$/);
});
