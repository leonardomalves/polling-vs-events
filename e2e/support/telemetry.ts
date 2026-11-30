/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.ts
 * @description Helpers of the telemetry specs: showChart opens the details tab that holds a chart before the spec checks it.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { expect, type Page } from '@playwright/test';
import { openTelemetryTab, type TelemetryTab } from './layout.js';

/**
 * Charts that live in the details tabs (the four of the main grid, db, http, latency and cpu, are always
 * on screen). The ids are the data-testid suffixes: chart-<id>.
 */
export const TAB_OF_CHART: Readonly<Record<string, TelemetryTab>> = {
  'latency-dist': 'latency',
  'http-errors': 'errors',
  saturation: 'saturation',
  events: 'events',
};

/** Activates the tab that holds the chart (when it is in one) and waits until the chart card is there. */
export async function showChart(page: Page, id: string): Promise<void> {
  const tab = TAB_OF_CHART[id];
  if (tab !== undefined) await openTelemetryTab(page, tab);
  await expect(page.getByTestId(`chart-${id}`), `chart ${id}`).toBeVisible();
}

/** Numeric part of a pt-BR reading ("20,5" is 20.5, "1.234,5" is 1234.5); NaN for "sem dados". */
export function readNumber(text: string | null): number {
  return Number.parseFloat((text ?? '').replace(/\./g, '').replace(',', '.'));
}
