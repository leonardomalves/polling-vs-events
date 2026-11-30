/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        textFit.spec.ts
 * @description Finish check: no text of the KPIs, page headers, chart cards, column headers, event flow and benchmark card is cut off, on the four routes at 1440x900 and 1920x1080, light and dark.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, test, type Page } from '@playwright/test';
import {
  assertNoScroll,
  COLOR_SCHEMES,
  FOLD_PAGES,
  VIEWPORTS,
  openTelemetryTab,
  useColorScheme,
  useViewport,
  waitForRoute,
} from '../support/layout.js';

// CONVENTION. Text must fit. When a label is too long for its place, the source gives a SHORT TEXT OF ITS
// OWN (never a CSS cut) and keeps the full sentence reachable (tooltip or aria-describedby). The only
// allowed cut is an element that carries the attribute data-truncate: it must then have
// text-overflow: ellipsis and the complete text in a title or an aria-label. Every other text element
// below has to satisfy scrollWidth <= clientWidth + 1, that is, nothing overflows or is clipped.

interface Offender {
  where: string;
  text: string;
  scrollWidth: number;
  clientWidth: number;
}

/** The text elements the finish check covers (see the list in the spec description). */
const SCOPES = [
  '[data-testid^="stat-"][data-variant]',
  'main header',
  'section[data-testid^="chart-"]',
  'main th',
  '[data-testid="event-flow"]',
  '[data-testid="benchmark-reference"]',
  '[data-testid="demo-load"]',
  '[data-testid="load-indicator"]',
  '[data-testid="how-it-works"]',
  '[data-testid="request-counter"]',
  '[data-testid="attention-strip"]',
  '[data-testid^="panel-"] > header',
] as const;

async function findCutText(
  page: Page,
): Promise<{ offenders: Offender[]; checked: number; badTruncate: string[] }> {
  return page.evaluate((scopes) => {
    const offenders: Offender[] = [];
    const badTruncate: string[] = [];
    let checked = 0;
    const seen = new Set<Element>();
    const describe = (el: Element): string =>
      `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}`;
    const roots = scopes.flatMap((s) => Array.from(document.querySelectorAll(s)));
    for (const root of roots) {
      for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.closest('[role="tooltip"], .sr-only, svg')) continue;
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent ?? '')
          .join('')
          .trim();
        if (own === '') continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        // an inline element has no box of its own: judge the block that holds it
        let box: Element = el;
        while (getComputedStyle(box).display === 'inline' && box.parentElement)
          box = box.parentElement;
        if (box.getBoundingClientRect().width === 0) continue;
        checked += 1;
        const truncated = el.closest('[data-truncate]');
        if (truncated) {
          const s = getComputedStyle(truncated);
          const titled =
            truncated.getAttribute('title') ?? truncated.getAttribute('aria-label') ?? '';
          if (s.textOverflow !== 'ellipsis' || titled.trim() === '')
            badTruncate.push(describe(truncated));
          continue;
        }
        if (box.scrollWidth > box.clientWidth + 1) {
          offenders.push({
            where: `${describe(box)} in ${describe(root)}`,
            text: own.slice(0, 60),
            scrollWidth: box.scrollWidth,
            clientWidth: box.clientWidth,
          });
        }
      }
    }
    return { offenders, checked, badTruncate };
  }, SCOPES);
}

async function assertTextFits(page: Page, label: string): Promise<void> {
  const { offenders, checked, badTruncate } = await findCutText(page);
  expect(checked, `${label}: the check found text to judge`).toBeGreaterThan(20);
  expect(offenders, `${label}: text that is cut or overflows`).toEqual([]);
  expect(
    badTruncate,
    `${label}: data-truncate needs an ellipsis and the full text in title or aria-label`,
  ).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  for (const scheme of COLOR_SCHEMES) {
    for (const fold of FOLD_PAGES) {
      test(`E2E-TEXT: ${fold.name} has no cut text at ${viewport.name} (${scheme} theme)`, async ({
        page,
      }) => {
        await useViewport(page, viewport);
        await useColorScheme(page, scheme);
        await waitForRoute(page, fold.route);
        if (fold.tab !== undefined) await openTelemetryTab(page, fold.tab);
        await assertTextFits(page, fold.name);
      });
    }
  }
}

// the KPIs with a value are wider than the ones without: check the telemetry strip while it has data
for (const scheme of COLOR_SCHEMES) {
  test(`E2E-TEXT: the telemetry KPIs fit with real values at 1440x900 (${scheme} theme)`, async ({
    page,
  }) => {
    await useViewport(page, VIEWPORTS[0]);
    await useColorScheme(page, scheme);
    await waitForRoute(page, '/telemetry');
    await page.getByTestId('demo-load-rate-normal').click();
    await page.getByTestId('demo-load-start').click();
    try {
      // the lag needs 20 events in the window, so wait until it shows a number
      await expect(page.getByTestId('stat-sse-lag-p95-value')).not.toHaveText(/sem dados/, {
        timeout: 25_000,
      });
      await expect(page.getByTestId('stat-fanout-value')).not.toHaveText(/sem dados/, {
        timeout: 10_000,
      });
      await assertTextFits(page, 'telemetry with data');
    } finally {
      const stop = page.getByTestId('demo-load-stop');
      if (await stop.isVisible()) await stop.click();
    }
  });
}

test('E2E-TEXT: the honesty notice of /comparacao is fully visible, without hover', async ({
  page,
}) => {
  for (const viewport of VIEWPORTS) {
    await useViewport(page, viewport);
    await waitForRoute(page, '/comparacao');
    const notice = page.getByTestId('compare-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText(/demonstração ao vivo; a medição oficial é o make bench/i);
    const fits = await notice.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, `notice fits at ${viewport.name}`).toBe(true);
  }
});

// the control with the custom field open and a high rate running (requested and effective, then the summary)
for (const route of ['/telemetry', '/comparacao'] as const) {
  for (const [viewport, scheme] of [
    [VIEWPORTS[0], 'light'],
    [VIEWPORTS[0], 'dark'],
    [VIEWPORTS[1], 'dark'],
  ] as const) {
    test(`E2E-TEXT: ${route} keeps the load control whole with a high custom rate at ${viewport.name} (${scheme} theme)`, async ({
      page,
    }) => {
      await useViewport(page, viewport);
      await useColorScheme(page, scheme);
      await waitForRoute(page, route);
      await page.getByTestId('demo-load-rate-custom').click();
      await page.getByTestId('demo-load-custom').fill('1000');
      await page.getByTestId('demo-load-start').click();
      await expect(page.getByTestId('demo-load-effective')).toHaveText(/^[\d.]+\/s$/, {
        timeout: 6_000,
      });
      await assertTextFits(page, `${route} running`);
      await expect(page.getByTestId('demo-load-progress')).toBeVisible();
      const running = await page.getByTestId('demo-load-progress').boundingBox();
      expect(running?.height).toBeLessThanOrEqual(32);
      await page.getByTestId('demo-load-stop').click();
      await expect(page.getByTestId('demo-load-summary')).toBeVisible();
      await assertTextFits(page, `${route} summary`);
      const summary = await page.getByTestId('demo-load-summary').boundingBox();
      expect(summary?.height, 'the summary stays in its 32 px slot').toBeLessThanOrEqual(32);
      await assertNoScroll(page);
    });
  }
}

// the indicator of the shell header, on every route, while a load runs and right after it stops
for (const [viewport, scheme] of [
  [VIEWPORTS[0], 'light'],
  [VIEWPORTS[0], 'dark'],
  [VIEWPORTS[1], 'light'],
  [VIEWPORTS[1], 'dark'],
] as const) {
  test(`E2E-TEXT: the load indicator of the header fits on every route at ${viewport.name} (${scheme} theme)`, async ({
    page,
  }) => {
    await useViewport(page, viewport);
    await useColorScheme(page, scheme);
    await waitForRoute(page, '/telemetry');
    await page.getByTestId('demo-load-rate-custom').click();
    await page.getByTestId('demo-load-custom').fill('1000');
    await page.getByTestId('demo-load-start').click();
    try {
      await expect(page.getByTestId('load-indicator-text')).toContainText(/efetivo [\d.]+\/s/, {
        timeout: 6_000,
      });
      for (const route of ['telemetry', 'comparacao', 'polling', 'events'] as const) {
        await page.getByTestId(`nav-${route}`).click();
        await expect(page).toHaveURL(new RegExp(`/${route}$`));
        const indicator = page.getByTestId('load-indicator');
        await expect(indicator).toContainText('Carga em andamento');
        await assertTextFits(page, `${route} with the indicator`);
        const box = await indicator.boundingBox();
        const header = await page.locator('header').first().boundingBox();
        expect(box && header && box.height <= header.height, `${route}: fits the header`).toBe(
          true,
        );
        expect(box && box.x >= 0 && box.x + box.width <= viewport.width).toBe(true);
        expect(header?.height).toBe(48);
        await assertNoScroll(page);
      }
    } finally {
      const stop = page.getByTestId('load-indicator-stop');
      if (await stop.isVisible()) await stop.click();
    }
    // the short outcome that stays a few seconds in the header
    await expect(page.getByTestId('load-indicator')).toContainText('Carga interrompida');
    await assertTextFits(page, 'indicator outcome');
  });
}
