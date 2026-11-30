/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        layout.spec.ts
 * @description US-007-CA-01 and CA-06: no page scrolls at 1440x900 and 1920x1080, light and dark, with 100 tickets loaded; below 1280x760 the page scrolls without cutting content.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test } from '@playwright/test';
import { ensureTickets } from '../support/api.js';
import {
  COLOR_SCHEMES,
  FOLD_PAGES,
  VIEWPORTS,
  assertNoScroll,
  openTelemetryTab,
  scrollMetrics,
  useColorScheme,
  useViewport,
  waitForRoute,
} from '../support/layout.js';

// the snapshot of the web image brings the 100 newest tickets: make sure there are that many
test.beforeAll(async () => {
  await ensureTickets(100);
});

for (const viewport of VIEWPORTS) {
  for (const scheme of COLOR_SCHEMES) {
    for (const fold of FOLD_PAGES) {
      test(`E2E-LAYOUT: ${fold.name} does not scroll at ${viewport.name} (${scheme} theme)`, async ({
        page,
      }) => {
        await useViewport(page, viewport);
        await useColorScheme(page, scheme);
        await waitForRoute(page, fold.route);
        if (fold.tab !== undefined) await openTelemetryTab(page, fold.tab);
        await assertNoScroll(page);
      });
    }
  }
}

test('E2E-LAYOUT: the tables of /comparacao hold 100 loaded tickets and scroll inside themselves', async ({
  page,
}) => {
  await useViewport(page, VIEWPORTS[0]);
  await waitForRoute(page, '/comparacao');
  for (const panel of ['panel-polling', 'panel-events']) {
    const region = page.getByTestId(panel).getByTestId('ticket-table-region');
    await expect
      .poll(() => page.getByTestId(panel).getByTestId('ticket-row').count())
      .toBeGreaterThanOrEqual(100);
    const sizes = await region.evaluate((el) => ({
      client: el.clientHeight,
      scroll: el.scrollHeight,
    }));
    expect(sizes.scroll, `${panel} scrolls inside`).toBeGreaterThan(sizes.client);
  }
  await assertNoScroll(page);
});

// US-007-CA-06: under 1280x760 the page flows and scrolls instead of cutting content
test('E2E-LAYOUT: below 1280x760 the page scrolls and nothing is cut', async ({ page }) => {
  await useViewport(page, { width: 1100, height: 700 });
  for (const route of ['/comparacao', '/polling', '/telemetry'] as const) {
    await waitForRoute(page, route);
    const m = await scrollMetrics(page);
    expect(m.scrollHeight, `${route} flows taller than the window`).toBeGreaterThan(m.innerHeight);
    expect(m.scrollWidth, `${route} has no horizontal scroll`).toBeLessThanOrEqual(m.innerWidth);
    // the last block is reachable by scrolling
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bottom = await page.evaluate(() => {
      const footer = document.querySelector('footer');
      return footer === null ? 0 : footer.getBoundingClientRect().bottom;
    });
    expect(bottom).toBeGreaterThan(0);
    expect(bottom).toBeLessThanOrEqual(m.innerHeight + 1);
  }
});

// US-007-CA-06: 200% zoom of a 1440x900 window is a 720x450 viewport
test('E2E-LAYOUT: at 200% zoom (720x450) the page scrolls vertically only', async ({ page }) => {
  await useViewport(page, { width: 720, height: 450 });
  await waitForRoute(page, '/comparacao');
  const m = await scrollMetrics(page);
  expect(m.scrollHeight).toBeGreaterThan(m.innerHeight);
  expect(m.scrollWidth).toBeLessThanOrEqual(m.innerWidth);
});

// the indicator of a running load sits in the 48 px header of every route without pushing the content
for (const viewport of VIEWPORTS) {
  for (const scheme of COLOR_SCHEMES) {
    test(`E2E-LAYOUT: no route scrolls and the header stays 48 px with a load running at ${viewport.name} (${scheme} theme)`, async ({
      page,
    }) => {
      await useViewport(page, viewport);
      await useColorScheme(page, scheme);
      await waitForRoute(page, '/telemetry');
      await page.getByTestId('demo-load-rate-leve').click();
      await page.getByTestId('demo-load-start').click();
      try {
        for (const route of ['telemetry', 'comparacao', 'polling', 'events'] as const) {
          await page.getByTestId(`nav-${route}`).click();
          await expect(page).toHaveURL(new RegExp(`/${route}$`));
          await expect(page.getByTestId('load-indicator')).toBeVisible();
          const header = await page.locator('header').first().boundingBox();
          expect(header?.height, `${route}: header height`).toBe(48);
          const main = await page.getByRole('main').boundingBox();
          expect(main?.y, `${route}: the content starts under the header`).toBeGreaterThanOrEqual(
            48,
          );
          await assertNoScroll(page);
        }
      } finally {
        const stop = page.getByTestId('load-indicator-stop');
        if (await stop.isVisible()) await stop.click();
      }
    });
  }
}
