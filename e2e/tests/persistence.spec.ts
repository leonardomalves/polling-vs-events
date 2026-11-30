/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        persistence.spec.ts
 * @description E2E-009: the telemetry history, its view preferences and the demo load survive a route change and a hidden browser tab; the load keeps one execution shared by the pages and is stoppable from the header.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import { API_URL } from '../support/api.js';
import { waitForRoute } from '../support/layout.js';

// BUG REPORT: "when I start the test (Gerar carga) and switch tabs, I lose the data".
// Steps: 1) open /telemetry, 2) click Gerar carga (Normal 5/s), 3) change page (/comparacao, /polling,
// /events) or switch the browser tab and come back, 4) look at the telemetry.
// Expected: the history of the charts goes on and the load keeps running until it ends or the user stops it.
// Obtained: the history was reset and the load was cancelled (state lived in the page and a hidden tab stopped it).
//
// ACCEPTANCE CRITERIA (E2E-009 covers A to D and G; E and F are by design and in the unit tests)
//  CA-A (routes): with the load running on /telemetry, going to another route and back does NOT reset the
//        history (the number of points of the series only grows) and does NOT cancel the load: it goes on
//        until 60 s, until the user stops it, until 3 consecutive errors or until the writes ceiling.
//  CA-B (global indicator): while a load runs, EVERY route shows in the shell header a compact, accessible
//        indicator ("Carga em andamento · pedido X/s · efetivo Y/s · N s restantes" + Parar) that fits the
//        48 px header without pushing the content or cutting text, in both themes, at 1440x900 and
//        1920x1080 (layout.spec and textFit.spec cover it). When the load ends or stops, the summary stays
//        where the control exists (/telemetry and /comparacao) and leaves the global header after seconds.
//  CA-C (browser tab): with the tab hidden the telemetry collection CONTINUES (the browser may throttle the
//        timers, which is fine: rates come from deltas of counters), the load does NOT stop, and when the tab
//        shows again the panel collects at once. The load pacing recovers a throttled timer in a hidden tab
//        (the average stays the requested one) but never passes the ceilings of requests in flight, writes
//        per run (100,000) and rate; a visible tab still forgives a frozen clock (domain and hook tests).
//  CA-D (preferences): the time window (1m/5m/15m), the axis (relative/clock), the paused state and the
//        selected "Detalhes" tab survive a route change in the same SPA session; switching the "Detalhes"
//        tabs neither loses nor recomputes data.
//  CA-E (by design, not persisted): the ticket feeds and counters of /polling, /events and /comparacao are
//        per page ("while the panel is open"); reloading the page (F5) clears the history (memory only).
//  CA-F (limits kept): history memory stays at 15 min; the load keeps its limits (one at a time, 60 s, rate
//        1..2,500, 64 in flight, 100,000 writes, 3 errors stop it, outside the panel counters); the aria-live
//        only speaks at the start, the end and on error, never about a background run.
//  CA-G (shared run): /comparacao shows the same single execution (start on one route, open the other, the
//        same run is going, Parar works).
//
// New data-testid: telemetry-page now carries data-points (points of the history of the session);
// load-indicator (+ load-indicator-text, load-indicator-stop, load-indicator-live) in the shell header.

const intervalMs = Number(process.env['E2E_TELEMETRY_INTERVAL_MS'] ?? 2000);

/** Newest change sequence of the API (GET /tickets?limit=1 answers the cursor). */
async function apiCursor(): Promise<number> {
  const res = await fetch(`${API_URL}/tickets?limit=1`);
  const body = (await res.json()) as { cursor: number };
  return body.cursor;
}

const points = async (page: Page): Promise<number> =>
  Number(await page.getByTestId('telemetry-page').getAttribute('data-points'));

async function openRoute(page: Page, nav: 'comparacao' | 'polling' | 'events' | 'telemetry') {
  await page.getByTestId(`nav-${nav}`).click();
  await expect(page).toHaveURL(new RegExp(`/${nav}$`));
}

async function stopIfRunning(page: Page): Promise<void> {
  const stop = page.getByTestId('load-indicator-stop');
  if (await stop.isVisible()) await stop.click();
}

/** Makes the page believe its tab is hidden (or visible again), the way the browser reports it. */
async function setTabVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { get: () => value, configurable: true });
    Object.defineProperty(document, 'hidden', {
      get: () => value === 'hidden',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test('E2E-009a: the history and the load survive a route change and the indicator is on every route', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  await expect.poll(() => points(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId('demo-load-rate-normal').click();
  await page.getByTestId('demo-load-start').click();
  try {
    await expect(page.getByTestId('demo-load-progress')).toBeVisible();
    // the same run shows in the header of the shell, on the page that has the control too
    await expect(page.getByTestId('load-indicator')).toContainText('Carga em andamento');
    // the history gets longer while the load runs
    const start = await points(page);
    await expect
      .poll(() => points(page), { timeout: 3 * intervalMs + 5_000 })
      .toBeGreaterThanOrEqual(start + 2);
    const before = await points(page);
    const cursorBefore = await apiCursor();

    for (const nav of ['comparacao', 'polling', 'events'] as const) {
      await openRoute(page, nav);
      const indicator = page.getByTestId('load-indicator');
      await expect(indicator).toBeVisible();
      await expect(indicator).toContainText('Carga em andamento');
      await expect(indicator).toContainText('pedido 5,0/s');
      await expect(indicator).toContainText(/efetivo/);
      await expect(indicator).toContainText(/\d+ s restantes/);
      await expect(page.getByTestId('load-indicator-stop')).toBeVisible();
      await page.waitForTimeout(1_200);
    }
    // writes kept arriving at the API while the user was on the other routes
    const cursorAway = await apiCursor();
    expect(cursorAway, 'the load kept writing on the other routes').toBeGreaterThan(
      cursorBefore + 3,
    );

    await openRoute(page, 'telemetry');
    // the history is still there, longer than before: it was never reset
    expect(await points(page)).toBeGreaterThanOrEqual(before);
    await expect(page.getByTestId('demo-load')).toHaveAttribute('data-running', 'true');
    await expect(page.getByTestId('demo-load-progress')).toBeVisible();
    await expect(page.getByTestId('demo-load-start')).toHaveCount(0);
    let last = await points(page);
    for (let i = 0; i < 2; i++) {
      await expect
        .poll(() => points(page), { timeout: 2 * intervalMs + 4_000 })
        .toBeGreaterThan(last);
      last = await points(page);
    }
    await expect(page.getByTestId('health-banner')).toHaveAttribute(
      'data-state',
      /^(ok|degraded)$/,
    );
    expect(await apiCursor()).toBeGreaterThan(cursorAway);
  } finally {
    await stopIfRunning(page);
  }

  // stopped from the control: it stops for good and the summary stays where the control is
  await expect(page.getByTestId('demo-load-summary')).toContainText('enviadas');
  await expect(page.getByTestId('demo-load-start')).toBeVisible();
  await page.waitForTimeout(1_000); // requests in flight settle
  const stopped = await apiCursor();
  await page.waitForTimeout(3_000);
  expect(await apiCursor(), 'no write after Parar').toBe(stopped);
  // the header drops the outcome after a few seconds
  await expect(page.getByTestId('load-indicator')).toHaveCount(0, { timeout: 10_000 });
});

test('E2E-009b: one run shared by /comparacao and /telemetry, stoppable from the header of any route', async ({
  page,
}) => {
  await waitForRoute(page, '/comparacao');
  await page.getByTestId('demo-load-rate-normal').click();
  await page.getByTestId('demo-load-start').click();
  try {
    await expect(page.getByTestId('demo-load-progress')).toBeVisible();
    await openRoute(page, 'telemetry');
    // the other control is the same execution: running, the same rate, no second Iniciar
    await expect(page.getByTestId('demo-load')).toHaveAttribute('data-running', 'true');
    await expect(page.getByTestId('demo-load-requested')).toHaveText('5,0/s');
    await expect(page.getByTestId('demo-load-start')).toHaveCount(0);
    await expect(page.getByTestId('demo-load-stop')).toHaveCount(1);
    await openRoute(page, 'polling');
    const cursor = await apiCursor();
    await page.waitForTimeout(2_000);
    expect(await apiCursor()).toBeGreaterThan(cursor);
    // Parar of the header, on a page that has no control
    await page.getByTestId('load-indicator-stop').click();
    await expect(page.getByTestId('load-indicator')).toContainText('Carga interrompida');
    await expect(page.getByTestId('load-indicator-stop')).toHaveCount(0);
    // the end is said once, by the header region, because this page has no control
    await expect(page.getByTestId('load-indicator-live')).toContainText('Carga interrompida');
  } finally {
    await stopIfRunning(page);
  }
  await page.waitForTimeout(1_000);
  const stopped = await apiCursor();
  await page.waitForTimeout(2_500);
  expect(await apiCursor()).toBe(stopped);
  // back where the control is, the summary of that run is still there
  await openRoute(page, 'comparacao');
  await expect(page.getByTestId('demo-load-summary')).toContainText('enviadas');
  await expect(page.getByTestId('demo-load-start')).toBeVisible();
});

test('E2E-009c: with the browser tab hidden the load keeps running, the telemetry keeps collecting and it collects at once when the tab shows again', async ({
  page,
  context,
}) => {
  await waitForRoute(page, '/telemetry');
  await expect.poll(() => points(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId('demo-load-rate-normal').click();
  await page.getByTestId('demo-load-start').click();
  try {
    await expect(page.getByTestId('demo-load-progress')).toBeVisible();
    const announced = await page.getByTestId('demo-load').locator('[aria-live]').textContent();
    const cursor = await apiCursor();
    const start = await points(page);

    // a second tab in front: if the browser reports the first as hidden, that is the real case; if it does
    // not (headless), the visibility the page reads is overridden, which is what the code reacts to
    const other = await context.newPage();
    await other.bringToFront();
    const real = await page.evaluate(() => document.visibilityState);
    await setTabVisibility(page, 'hidden');
    test.info().annotations.push({
      type: 'measured',
      description: `visibilityState reported by the browser after bringToFront: ${real}; overridden to hidden for the check`,
    });
    await page.waitForTimeout(5_000);

    // the load did not stop and its writes reached the API
    expect(await apiCursor(), 'the load kept writing with the tab hidden').toBeGreaterThan(
      cursor + 5,
    );
    // the telemetry went on collecting (the gap is at most what a throttled timer allows)
    expect(await points(page), 'collections while hidden').toBeGreaterThanOrEqual(start + 1);
    // nothing new was announced about it
    expect(await page.getByTestId('demo-load').locator('[aria-live]').textContent()).toBe(
      announced,
    );

    await other.close();
    await page.bringToFront();
    const hiddenPoints = await points(page);
    await setTabVisibility(page, 'visible');
    // the panel collects at once on return, without waiting for the next timer
    await expect.poll(() => points(page), { timeout: 1_000 }).toBeGreaterThan(hiddenPoints);
    await expect(page.getByTestId('demo-load')).toHaveAttribute('data-running', 'true');
    await expect(page.getByTestId('demo-load-summary')).toHaveCount(0);
  } finally {
    await setTabVisibility(page, 'visible');
    await stopIfRunning(page);
  }
  await expect(page.getByTestId('demo-load-summary')).toContainText('0 com erro');
});

test('E2E-009d: the window, the axis, the pause and the open details tab survive a route change; the tabs do not lose data', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  await expect.poll(() => points(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

  // switching the details tabs neither loses nor recomputes: the history does not shrink and no scrape is made
  const scrapes: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/metrics')) scrapes.push(request.url());
  });
  const before = await points(page);
  const scrapesBefore = scrapes.length;
  for (const tab of ['errors', 'saturation', 'events', 'latency', 'errors'] as const) {
    await page.getByTestId(`details-${tab}`).click();
    await expect(page.getByTestId(`details-${tab}`)).toHaveAttribute('aria-selected', 'true');
    expect(await points(page), `points after opening ${tab}`).toBeGreaterThanOrEqual(before);
  }
  // the clicks take milliseconds: at most the scheduled scrape can fall in between, none is caused by a tab
  expect(scrapes.length - scrapesBefore).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('chart-http-errors')).toBeVisible();

  await page.getByTestId('range-1m').click();
  await page.getByTestId('axis-absolute').click();
  await page.getByTestId('telemetry-pause').click();
  await expect(page.getByTestId('telemetry-freshness')).toHaveText('Coleta pausada');
  const frozen = await points(page);

  for (const nav of ['comparacao', 'events', 'polling'] as const) await openRoute(page, nav);
  await page.waitForTimeout(intervalMs + 1_000);
  await openRoute(page, 'telemetry');

  await expect(page.getByTestId('range-1m')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('range-5m')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('axis-absolute')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('details-errors')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('chart-http-errors')).toBeVisible();
  await expect(page.getByTestId('telemetry-pause')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('telemetry-freshness')).toHaveText('Coleta pausada');
  // paused is the choice of the user: it held on the other routes too
  expect(await points(page)).toBe(frozen);

  await page.getByTestId('telemetry-pause').click();
  await expect.poll(() => points(page), { timeout: 3 * intervalMs }).toBeGreaterThan(frozen);
});

test('E2E-009e: reloading the page clears the history (memory only, by design)', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  await expect.poll(() => points(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  await page.reload();
  await expect(page.getByTestId('telemetry-page')).toBeVisible();
  // a fresh history: it starts again from the first collection (a few points at most right after the load)
  await expect.poll(() => points(page)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('range-5m')).toHaveAttribute('aria-pressed', 'true');
});

test('E2E-009f: the load control keeps the user choice: a custom 20/s run shows as such on the other control, and after Parar', async ({
  page,
}) => {
  await waitForRoute(page, '/telemetry');
  await page.getByTestId('demo-load-rate-custom').click();
  await page.getByTestId('demo-load-custom').fill('20');
  await page.getByTestId('demo-load-start').click();
  try {
    await expect(page.getByTestId('demo-load-progress')).toBeVisible();
    await openRoute(page, 'comparacao');
    await expect(page.getByTestId('demo-load')).toHaveAttribute('data-running', 'true');
    await expect(page.getByTestId('demo-load-rate-custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('demo-load-rate-normal')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.getByTestId('demo-load-custom')).toHaveValue('20');
    await expect(page.getByTestId('demo-load-custom')).toBeDisabled();
    await expect(page.getByTestId('demo-load-requested')).toHaveText('20/s');
    await page.getByTestId('demo-load-stop').click();
    await expect(page.getByTestId('demo-load-start')).toBeVisible();
    await expect(page.getByTestId('demo-load-rate-custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('demo-load-custom')).toHaveValue('20');
    await expect(page.getByTestId('demo-load-custom')).toBeEnabled();
    await openRoute(page, 'telemetry');
    await expect(page.getByTestId('demo-load-rate-custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('demo-load-custom')).toHaveValue('20');
  } finally {
    await stopIfRunning(page);
  }
});
