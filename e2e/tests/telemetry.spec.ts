/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.spec.ts
 * @description End-to-end tests of the telemetry dashboard (/telemetry): health banner, scoreboards, charts, live writes, table view, time window.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { createTicket, uniqueTitle } from '../support/api.js';

const STAT_IDS = [
  'http-rps',
  'db-reads',
  'db-writes',
  'events-published',
  'events-received',
  'http-p95',
  'db-p95',
  'sse-lag-p95',
  'error-rate',
  'sse-clients',
  'replay-fill',
  'cpu',
  'memory',
  'pool-waiting',
] as const;

const CHART_IDS = ['db', 'http', 'latency', 'events', 'saturation', 'cpu', 'memory'] as const;

/** Numeric part of a pt-BR tile value ("1,5 consultas/s" is 1.5); NaN for "sem dados". */
async function tileNumber(page: Page, id: string): Promise<number> {
  const text = (await page.getByTestId(`stat-${id}-value`).textContent()) ?? '';
  return Number.parseFloat(text.replace(/\./g, '').replace(',', '.'));
}

test('E2E-TEL-001: / opens /telemetry with the health banner and the nav entry', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/telemetry$/);
  await expect(page.getByTestId('telemetry-page')).toBeVisible();
  await expect(page.getByTestId('nav-telemetry')).toHaveAttribute('aria-current', 'page');
  // the banner leaves "Sem dados" once the first scrapes are in
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
  await expect(page.getByTestId('telemetry-freshness')).toContainText('Última coleta há');
});

test('E2E-TEL-002: at least ten scoreboards show a value and the charts draw SVG', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
  for (const id of STAT_IDS) {
    await expect(page.getByTestId(`stat-${id}`), id).toBeVisible();
  }
  await expect
    .poll(
      async () => {
        let withValue = 0;
        for (const id of STAT_IDS) {
          const text = (await page.getByTestId(`stat-${id}-value`).textContent()) ?? '';
          if (text !== '' && !text.includes('sem dados')) withValue++;
        }
        return withValue;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(10);

  for (const id of CHART_IDS) {
    await expect(page.getByTestId(`chart-${id}`), id).toBeVisible();
    await expect(page.getByTestId(`chart-${id}-svg`), id).toBeVisible();
  }
});

test('E2E-TEL-003: creating tickets through the API raises the database writes scoreboard', async ({
  page,
}) => {
  await page.goto('/telemetry');
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });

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
          const writes = await tileNumber(page, 'db-writes');
          const published = await tileNumber(page, 'events-published');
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
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
  const toggle = page.getByTestId('chart-db-table-toggle');
  await expect(toggle).toHaveText('Ver como tabela');
  await toggle.click();
  const table = page.getByTestId('chart-db-table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveText(['Horário', 'Leituras', 'Escritas']);
  await expect(table.getByRole('row')).not.toHaveCount(1); // header plus at least one reading
  await expect(page.getByTestId('chart-db-svg')).toHaveCount(0);
  await expect(toggle).toHaveText('Ver como gráfico');
  await toggle.click();
  await expect(page.getByTestId('chart-db-svg')).toBeVisible();
});

test('E2E-TEL-005: the time window can be changed and the collection paused', async ({ page }) => {
  await page.goto('/telemetry');
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
  await expect(page.getByTestId('range-5m')).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['1m', '15m', '5m'] as const) {
    await page.getByTestId(`range-${id}`).click();
    await expect(page.getByTestId(`range-${id}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('chart-db-svg')).toBeVisible();
  }

  await page.getByTestId('telemetry-pause').click();
  await expect(page.getByTestId('telemetry-freshness')).toHaveText('Coleta pausada');
  await page.getByTestId('telemetry-pause').click();
  await expect(page.getByTestId('telemetry-freshness')).toContainText('Última coleta há');
});

test('E2E-TEL-006: the chart tooltip opens from the keyboard', async ({ page }) => {
  await page.goto('/telemetry');
  await expect(page.getByTestId('health-banner')).toHaveAttribute('data-state', /^(ok|degraded)$/, {
    timeout: 15_000,
  });
  const focus = page.getByTestId('chart-db-focus');
  await focus.focus();
  await expect(page.getByTestId('chart-db-tooltip')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('chart-db-tooltip')).toContainText('Leituras');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('chart-db-tooltip')).toHaveCount(0);
});

test('E2E-TEL-007: /polling and /events keep working and show the delivery scoreboards', async ({
  page,
}) => {
  for (const mode of ['polling', 'events'] as const) {
    await page.goto(`/${mode}`);
    await expect(page.getByTestId(`page-${mode}`)).toBeVisible();
    await expect(page.getByTestId('delivery-scoreboard')).toBeVisible();
    await expect(page.getByTestId('stat-delivery-p95')).toBeVisible();
    // the counter never includes /metrics scrapes: no scrape happens on these pages
    await expect(page.getByTestId('request-count-metrics')).toHaveCount(0);
  }
});
