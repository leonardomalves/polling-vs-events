/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        a11y.spec.ts
 * @description US-007-CA-07: axe without serious or critical violations in both themes, no CSP violation and no request to another origin.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { API_URL } from '../support/api.js';
import {
  COLOR_SCHEMES,
  ROUTES,
  TELEMETRY_TABS,
  openTelemetryTab,
  useColorScheme,
  waitForRoute,
} from '../support/layout.js';

declare global {
  interface Window {
    __cspViolations?: string[];
  }
}

/** Records every securitypolicyviolation event of the page, from the first script on. */
async function watchCsp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations?.push(
        `${event.violatedDirective} blocked ${event.blockedURI || '(inline)'} at ${event.sourceFile}:${event.lineNumber}`,
      );
    });
  });
}

const cspViolations = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.__cspViolations ?? []);

for (const scheme of COLOR_SCHEMES) {
  for (const route of ROUTES) {
    test(`E2E-A11Y: ${route} has no serious or critical axe violation (${scheme} theme)`, async ({
      page,
    }) => {
      await useColorScheme(page, scheme);
      await waitForRoute(page, route);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        blocking.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
        })),
        `axe on ${route} (${scheme})`,
      ).toEqual([]);
    });
  }
}

// every tab of the details panel of /telemetry is part of the page and gets the same check
for (const scheme of COLOR_SCHEMES) {
  for (const tab of TELEMETRY_TABS) {
    test(`E2E-A11Y: /telemetry tab ${tab} has no serious or critical axe violation (${scheme} theme)`, async ({
      page,
    }) => {
      await useColorScheme(page, scheme);
      await waitForRoute(page, '/telemetry');
      await openTelemetryTab(page, tab);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        blocking.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
        })),
        `axe on /telemetry ${tab} (${scheme})`,
      ).toEqual([]);
    });
  }
}

test('E2E-A11Y: the theme switch applies the choice and the page keeps passing axe', async ({
  page,
}) => {
  await useColorScheme(page, 'light');
  await waitForRoute(page, '/telemetry');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id),
  ).toEqual([]);
  // the saved choice survives a reload and is applied before the first paint
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('E2E-A11Y: no route breaks the CSP and none talks to another origin', async ({
  page,
  baseURL,
}) => {
  const allowed = new Set([
    new URL(baseURL ?? 'http://localhost:8090').origin,
    new URL(API_URL).origin,
  ]);
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return;
    if (!allowed.has(new URL(url).origin)) foreign.push(url);
  });
  await watchCsp(page);

  for (const scheme of COLOR_SCHEMES) {
    await useColorScheme(page, scheme);
    for (const route of ROUTES) {
      await waitForRoute(page, route);
      expect(await cspViolations(page), `CSP violations on ${route} (${scheme})`).toEqual([]);
    }
  }
  expect(foreign, 'requests to origins other than the web and the API').toEqual([]);
});

test('E2E-A11Y: fonts and scripts come from the same origin', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://localhost:8090').origin;
  const external: string[] = [];
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (
      ['font', 'script', 'stylesheet'].includes(type) &&
      new URL(response.url()).origin !== origin
    ) {
      external.push(`${type} ${response.url()}`);
    }
  });
  await waitForRoute(page, '/telemetry');
  const fonts = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  );
  expect(fonts.length, 'self-hosted fonts were loaded').toBeGreaterThan(0);
  expect(external).toEqual([]);
});
