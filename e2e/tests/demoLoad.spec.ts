/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        demoLoad.spec.ts
 * @description E2E-008 (US-008): the demo load control makes real writes that light up the telemetry and both panels of the comparison, stops on request, never starts by itself and does not inflate the request counters of the panels.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { API_URL } from '../support/api.js';
import { assertNoScroll, waitForRoute } from '../support/layout.js';
import { readNumber } from '../support/telemetry.js';

// each test runs the load for a few seconds only, so it creates a few dozen tickets at most
const intervalMs = Number(process.env['E2E_POLL_INTERVAL_MS'] ?? 2000);

/**
 * Counts the writes (POST and PATCH) that this page sends to the API. The specs judge the page by what it
 * sends, not by the global cursor of the API, which any other writer (another run, another tab) moves too.
 */
function countWrites(page: Page): { count: () => number } {
  let n = 0;
  page.on('request', (request) => {
    if (request.url().startsWith(API_URL) && ['POST', 'PATCH'].includes(request.method())) n += 1;
  });
  return { count: () => n };
}

/**
 * Records the ids of the tickets this page created and tells the newest change sequence among them. The
 * count is per page, so other writers (another run, another tab) cannot move it.
 */
function trackCreated(page: Page): { cursor: () => Promise<number>; ids: () => string[] } {
  const ids: string[] = [];
  page.on('response', (response) => {
    const request = response.request();
    if (request.method() !== 'POST' || !response.url().endsWith('/tickets') || !response.ok())
      return;
    void response
      .json()
      .then((body: { id?: string }) => {
        if (typeof body.id === 'string') ids.push(body.id);
      })
      .catch(() => undefined);
  });
  return {
    ids: () => ids,
    cursor: async () => {
      const seqs = await Promise.all(
        ids.map(async (id) => {
          const res = await fetch(`${API_URL}/tickets/${id}`);
          return ((await res.json()) as { changeSeq: number }).changeSeq;
        }),
      );
      return Math.max(0, ...seqs);
    },
  };
}

async function stopLoad(page: Page): Promise<void> {
  const stop = page.getByTestId('demo-load-stop');
  if (await stop.isVisible()) await stop.click();
}

test('E2E-008a: the load never starts by itself', async ({ page }) => {
  const writes = countWrites(page);
  await waitForRoute(page, '/telemetry');
  await page.waitForTimeout(3_000);
  await expect(page.getByTestId('demo-load')).toBeVisible();
  await expect(page.getByTestId('demo-load-progress')).toHaveCount(0);
  expect(writes.count()).toBe(0);
  await expect(page.getByTestId('demo-load-rate-normal')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('demo-load-help')).toContainText(
    'tickets reais no laboratório local',
  );
  await expect(page.getByTestId('demo-load-help')).toContainText('make bench');
});

test('E2E-008b: on /telemetry the load fills the flow within three collections and stops for good', async ({
  page,
}) => {
  const writes = countWrites(page);
  const mine = trackCreated(page);
  await waitForRoute(page, '/telemetry');
  const before = await mine.cursor();
  await page.getByTestId('demo-load-rate-normal').click();
  await page.getByTestId('demo-load-start').click();
  await expect(page.getByTestId('demo-load-progress')).toBeVisible();
  await expect(page.getByTestId('demo-load-stop')).toBeVisible();
  try {
    await expect
      .poll(
        async () => {
          const writes = readNumber(await page.getByTestId('flow-post-value').textContent());
          return Number.isNaN(writes) ? 0 : writes;
        },
        { timeout: 12_000 },
      )
      .toBeGreaterThan(0);
  } finally {
    await stopLoad(page);
  }
  await expect(page.getByTestId('demo-load-summary')).toContainText('enviadas');
  await expect(page.getByTestId('demo-load-summary')).toContainText('0 com erro');
  await expect(page.getByTestId('demo-load-start')).toBeVisible();

  // in-flight requests settle, then nothing else may arrive
  await page.waitForTimeout(1_000);
  const stopped = await mine.cursor();
  const sent = writes.count();
  expect(stopped).toBeGreaterThan(before);
  await page.waitForTimeout(3_000);
  // nothing more from this page, and no new ticket of the load in the API
  expect(writes.count()).toBe(sent);
  expect(await mine.cursor()).toBe(stopped);
});

test('E2E-008c: on /comparacao the new rows light up in both panels and the panel counters are not distorted', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  const count = async (panel: 'polling' | 'events'): Promise<number> =>
    Number(await page.getByTestId(`panel-${panel}`).getByTestId('request-count').textContent());
  await page.waitForTimeout(intervalMs + 500); // let the initial requests settle
  const eventsBefore = await count('events');
  const pollingBefore = await count('polling');
  const t0 = Date.now();

  await page.getByTestId('demo-load-rate-leve').click();
  await page.getByTestId('demo-load-start').click();
  const rows = (panel: string) =>
    page.getByTestId(panel).getByTestId('ticket-row').filter({ hasText: 'Carga de demonstração' });
  try {
    await expect(rows('panel-events').first()).toBeVisible({ timeout: 3_000 });
    await expect(rows('panel-polling').first()).toBeVisible({ timeout: intervalMs + 3_000 });
    // the accent of the title came through as UTF-8
    await expect(rows('panel-events').first()).toContainText('Carga de demonstração');
    await page.waitForTimeout(2_000);
  } finally {
    await stopLoad(page);
  }
  await page.waitForTimeout(1_000);

  // events: no request at all because of the load; polling: only its own polls, none for the writes
  expect(await count('events')).toBe(eventsBefore);
  const elapsed = Date.now() - t0;
  expect((await count('polling')) - pollingBefore).toBeLessThanOrEqual(
    Math.ceil(elapsed / intervalMs) + 2,
  );
  await expect(page.getByTestId('panel-polling').getByTestId('request-count-write')).toHaveCount(0);
});

test('E2E-008d: the control works by keyboard (Enter starts, Space stops)', async ({ page }) => {
  await waitForRoute(page, '/telemetry');
  await page.getByTestId('demo-load-rate-leve').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('demo-load-rate-leve')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('demo-load-start').focus();
  await expect(page.getByTestId('demo-load-start')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('demo-load-progress')).toBeVisible();
  await page.waitForTimeout(1_000);
  await page.getByTestId('demo-load-stop').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('demo-load-progress')).toHaveCount(0);
  await expect(page.getByTestId('demo-load-summary')).toBeVisible();
});

test('E2E-008e: the live region is polite and only changes at the start and at the end', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  const live = page.getByTestId('demo-load').locator('[aria-live="polite"]');
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText('');
  await page.getByTestId('demo-load-rate-leve').click();
  await page.getByTestId('demo-load-start').click();
  await expect(live).toContainText('Carga iniciada');
  const text = await live.textContent();
  await page.waitForTimeout(2_000);
  expect(await live.textContent()).toBe(text);
  await stopLoad(page);
  await expect(live).toContainText('Carga interrompida');
});

test('E2E-008f: a custom rate of 20/s writes close to what was asked and never above the ceiling', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  await expect(page.getByTestId('demo-load-custom')).toHaveCount(0);
  await page.getByTestId('demo-load-rate-custom').click();
  const input = page.getByTestId('demo-load-custom');
  await expect(input).toHaveValue('5'); // the last rate chosen (Normal by default)
  await expect(input).toHaveAttribute('min', '1');
  await expect(input).toHaveAttribute('max', '2500');
  // invalid entries disable Iniciar and say the range in text
  for (const bad of ['0', '2501', '']) {
    await input.fill(bad);
    await expect(page.getByTestId('demo-load-start')).toBeDisabled();
    await expect(page.getByTestId('demo-load-error')).toHaveText('Use um inteiro de 1 a 2.500');
  }
  await input.fill('20');
  await expect(page.getByTestId('demo-load-start')).toBeEnabled();
  await expect(page.getByTestId('demo-load-error')).toHaveCount(0);

  const writes = countWrites(page);
  const mine = trackCreated(page);
  const t0 = Date.now();
  await page.getByTestId('demo-load-start').click();
  await expect(page.getByTestId('demo-load-progress')).toBeVisible();
  await page.waitForTimeout(3_000);
  await stopLoad(page);
  const seconds = (Date.now() - t0) / 1000;
  await expect(page.getByTestId('demo-load-summary')).toContainText('enviadas');
  await page.waitForTimeout(1_000);
  const written = writes.count();
  // what was sent has landed in the API
  expect(mine.ids().length).toBeGreaterThan(0);
  expect(await mine.cursor()).toBeGreaterThan(0);
  test.info().annotations.push({
    type: 'measured',
    description: `${written} writes in ${seconds.toFixed(1)} s (asked 20/s, ceiling 100/s)`,
  });
  // close to the request (a ramp at the start and the stop lose a little), never above the rate
  expect(written).toBeGreaterThanOrEqual(20 * seconds * 0.6);
  expect(written).toBeLessThanOrEqual(20 * seconds + 2);
  expect(written).toBeLessThanOrEqual(100 * seconds);
});

for (const route of ['/telemetry', '/comparacao'] as const) {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`E2E-008g: ${route} still fits one screen with the custom field open at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await waitForRoute(page, route);
      await page.getByTestId('demo-load-rate-custom').click();
      await expect(page.getByTestId('demo-load-custom')).toBeVisible();
      await assertNoScroll(page);
      const box = await page.getByTestId('demo-load').boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= size.width).toBe(true);
      if (route === '/telemetry') expect(box?.height).toBeLessThanOrEqual(33);
    });
  }
}

test('E2E-008h: a high custom rate (1.000/s) shows requested and effective, a counted summary, and Parar ends it', async ({
  page,
}) => {
  const writes = countWrites(page);
  await waitForRoute(page, '/telemetry');
  await page.getByTestId('demo-load-rate-custom').click();
  const input = page.getByTestId('demo-load-custom');
  await input.fill('2500');
  await expect(page.getByTestId('demo-load-start')).toBeEnabled();
  await input.fill('1000');
  await page.getByTestId('demo-load-start').click();
  await expect(page.getByTestId('demo-load-progress')).toBeVisible();
  await expect(page.getByTestId('demo-load-requested')).toHaveText('1.000/s');
  // the effective rate is a moving average of about 2 s: it shows a number after that
  await expect(page.getByTestId('demo-load-effective')).toHaveText(/^[\d.]+\/s$/, {
    timeout: 5_000,
  });
  const effective = readNumber(
    ((await page.getByTestId('demo-load-effective').textContent()) ?? '').replace('/s', ''),
  );
  expect(effective).toBeGreaterThan(1);
  expect(effective).toBeLessThanOrEqual(1000);
  await stopLoad(page);
  await expect(page.getByTestId('demo-load-progress')).toHaveCount(0);
  const summary = (await page.getByTestId('demo-load-summary').textContent()) ?? '';
  test.info().annotations.push({ type: 'measured', description: summary });
  expect(summary).toMatch(
    /^pedido 1\.000\/s · efetivo [\d.,]+\/s · [\d.]+ enviadas · [\d.]+ descartadas · [\d.]+ com erro$/,
  );
  // the summary is the one the page counted: sent plus failed to send is what went on the wire
  const sent = Number((summary.match(/· ([\d.]+) enviadas/)?.[1] ?? '0').replace(/\./g, ''));
  expect(sent).toBeGreaterThan(100);
  expect(writes.count()).toBeLessThanOrEqual(sent);
  expect(writes.count()).toBeGreaterThan(0);
  // nothing more goes out after Parar
  const after = writes.count();
  await page.waitForTimeout(1_500);
  expect(writes.count()).toBe(after);
});
