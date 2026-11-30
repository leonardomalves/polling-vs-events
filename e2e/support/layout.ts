/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        layout.ts
 * @description Helpers for the layout, accessibility and CSP specs: no-scroll assertion, viewports, color schemes, routes, telemetry tabs and readiness waits.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, type Page } from '@playwright/test';

export type ColorScheme = 'light' | 'dark';

/** Both themes of US-007: the page follows prefers-color-scheme until the user picks one. */
export const COLOR_SCHEMES: readonly ColorScheme[] = ['light', 'dark'];

/** The two first-fold resolutions of US-007-CA-01. */
export const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
] as const;

export interface Viewport {
  width: number;
  height: number;
}

/** Every route of the dashboard; /comparacao is the home page. */
export const ROUTES = ['/comparacao', '/polling', '/events', '/telemetry'] as const;

/** Routes that must fit one screen (US-007-CA-01). */
export const FOLD_ROUTES = ROUTES;

/** The tabs of the details panel of /telemetry; each one must fit one screen too. */
export const TELEMETRY_TABS = ['latency', 'errors', 'saturation', 'events'] as const;
export type TelemetryTab = (typeof TELEMETRY_TABS)[number];

/** One page of the layout matrix: a route, and for /telemetry the tab that is open. */
export interface FoldPage {
  name: string;
  route: (typeof ROUTES)[number];
  tab?: TelemetryTab;
}

export const FOLD_PAGES: readonly FoldPage[] = [
  { name: '/comparacao', route: '/comparacao' },
  { name: '/polling', route: '/polling' },
  { name: '/events', route: '/events' },
  ...TELEMETRY_TABS.map((tab) => ({
    name: `/telemetry (aba ${tab})`,
    route: '/telemetry' as const,
    tab,
  })),
];

export interface ScrollMetrics {
  scrollHeight: number;
  innerHeight: number;
  scrollWidth: number;
  innerWidth: number;
}

export async function scrollMetrics(page: Page): Promise<ScrollMetrics> {
  return page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

/** US-007-CA-01: the page does not scroll (scrollHeight <= innerHeight and scrollWidth <= innerWidth). */
export async function assertNoScroll(page: Page): Promise<void> {
  const m = await scrollMetrics(page);
  expect(m.scrollHeight, `vertical scroll: ${JSON.stringify(m)}`).toBeLessThanOrEqual(
    m.innerHeight,
  );
  expect(m.scrollWidth, `horizontal scroll: ${JSON.stringify(m)}`).toBeLessThanOrEqual(
    m.innerWidth,
  );
}

export async function useViewport(page: Page, size: Viewport): Promise<void> {
  await page.setViewportSize({ width: size.width, height: size.height });
}

/** Emulates prefers-color-scheme (a fresh context has no saved choice, so the system preference applies). */
export async function useColorScheme(page: Page, scheme: ColorScheme): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
}

/** Opens a tab of the details panel of /telemetry and waits until it is the selected one. */
export async function openTelemetryTab(page: Page, tab: TelemetryTab): Promise<void> {
  await page.getByTestId(`details-${tab}`).click();
  await expect(page.getByTestId(`details-${tab}`)).toHaveAttribute('aria-selected', 'true');
}

/** Waits until the route shows live data (the same signals the functional specs use). */
export async function waitForRoute(page: Page, route: string): Promise<void> {
  await page.goto(route);
  if (route === '/telemetry') {
    await expect(page.getByTestId('health-banner')).toHaveAttribute(
      'data-state',
      /^(ok|degraded)$/,
      {
        timeout: 15_000,
      },
    );
  } else if (route === '/comparacao') {
    await expect(
      page.getByTestId('panel-polling').getByTestId('connection-status'),
    ).toHaveAttribute('data-state', 'polling', { timeout: 15_000 });
    await expect(page.getByTestId('panel-events').getByTestId('connection-status')).toHaveAttribute(
      'data-state',
      'open',
      { timeout: 15_000 },
    );
    await expect(page.getByTestId('panel-polling').getByTestId('ticket-row').first()).toBeVisible();
    await expect(page.getByTestId('panel-events').getByTestId('ticket-row').first()).toBeVisible();
  } else if (route === '/polling') {
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'polling', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('ticket-count')).toBeVisible();
  } else if (route === '/events') {
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'open', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('ticket-count')).toBeVisible();
  } else {
    await expect(page.getByRole('main')).toBeVisible();
  }
}
