/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        screenshots.spec.ts
 * @description Generates the screenshots of docs/img from the running stack: real activity first (the "Gerar carga" control and a few writes through the API), then 1440x900 captures. Not part of the default "test" script; run it with "pnpm --filter @pve/e2e run screenshots".
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTicket, ensureTickets, uniqueTitle } from '../support/api.js';
import { waitForRoute, type ColorScheme } from '../support/layout.js';

const OUT_DIR = fileURLToPath(new URL('../../docs/img/', import.meta.url));
const VIEWPORT = { width: 1440, height: 900 } as const;

// seconds of real load before a capture, so charts, counters and tables are alive
const LOAD_SECONDS = Number(process.env['SHOT_LOAD_SECONDS'] ?? 18);

test.use({ viewport: VIEWPORT, deviceScaleFactor: 1 });
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  mkdirSync(OUT_DIR, { recursive: true });
  // a fresh stack has an empty table: the route helpers wait for rows in both panels, so seed first
  // (the same precondition as layout.spec.ts)
  await ensureTickets(100);
});

async function shot(page: Page, name: string): Promise<void> {
  // the caret and any running animation would make two runs differ for no reason
  await page.screenshot({
    path: `${OUT_DIR}${name}.png`,
    animations: 'disabled',
    caret: 'hide',
  });
}

async function scheme(page: Page, value: ColorScheme): Promise<void> {
  await page.emulateMedia({ colorScheme: value, reducedMotion: 'reduce' });
  await page.waitForTimeout(600);
}

async function startLoad(page: Page, preset: 'leve' | 'normal' | 'alta'): Promise<void> {
  await page.getByTestId(`demo-load-rate-${preset}`).click();
  await page.getByTestId('demo-load-start').click();
  await expect(page.getByTestId('demo-load-progress')).toBeVisible();
}

async function stopLoad(page: Page): Promise<void> {
  const stop = page.getByTestId('demo-load-stop');
  if (await stop.isVisible()) await stop.click();
}

/** A few writes through the API, paced, so the single-mode pages have changes to show. */
async function trickle(count: number, everyMs: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await createTicket(uniqueTitle('Chamado de exemplo'));
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

test('comparacao: dark and light, with the load running', async ({ page }) => {
  await scheme(page, 'dark');
  await waitForRoute(page, '/comparacao');
  await startLoad(page, 'normal');
  await page.waitForTimeout(LOAD_SECONDS * 1000);
  await shot(page, 'comparacao-dark');
  await scheme(page, 'light');
  await shot(page, 'comparacao-light');
  await stopLoad(page);
});

test('telemetria: dark and light, with the load running', async ({ page }) => {
  await scheme(page, 'dark');
  await waitForRoute(page, '/telemetry');
  await startLoad(page, 'normal');
  await page.waitForTimeout(LOAD_SECONDS * 1000);
  await shot(page, 'telemetria-dark');
  await scheme(page, 'light');
  await shot(page, 'telemetria-light');
  await stopLoad(page);
});

test('polling and events: dark', async ({ page }) => {
  await scheme(page, 'dark');
  await waitForRoute(page, '/polling');
  await trickle(8, 1000);
  await page.waitForTimeout(3000);
  await shot(page, 'polling-dark');

  await waitForRoute(page, '/events');
  await trickle(8, 1000);
  await page.waitForTimeout(2000);
  await shot(page, 'eventos-dark');
});

test('load control with the custom field open', async ({ page }) => {
  await scheme(page, 'dark');
  await waitForRoute(page, '/telemetry');
  // a few scrapes first, so the KPIs behind the control show readings and not "sem dados"
  await page.waitForTimeout(7000);
  await page.getByTestId('demo-load-rate-custom').click();
  const input = page.getByTestId('demo-load-custom');
  await input.fill('20');
  // the help tooltip shows on focus or hover of the info button
  await page.getByRole('button', { name: /Mais informações sobre a carga/ }).hover();
  await page.waitForTimeout(400);
  const box = await page.getByTestId('demo-load').boundingBox();
  if (box === null) throw new Error('the load control has no box');
  const pad = 16;
  await page.screenshot({
    path: `${OUT_DIR}carga-personalizada.png`,
    animations: 'disabled',
    caret: 'hide',
    clip: {
      // the full width of the page, so the slice reads as part of the telemetry screen
      x: 0,
      y: Math.max(0, box.y - pad),
      width: VIEWPORT.width,
      height: box.height + 300,
    },
  });
});
