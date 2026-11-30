/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetryPrefs.ts
 * @description Pure definitions of the telemetry view preferences that live for the whole session (time window, axis, open details tab) and the load indicator timings.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export type RangeId = '1m' | '5m' | '15m';
export type TimeAxis = 'relative' | 'absolute';
export type DetailTabId = 'latency' | 'errors' | 'saturation' | 'events';

export interface TelemetryPrefs {
  range: RangeId;
  axis: TimeAxis;
  detailTab: DetailTabId;
}

/** What a fresh session shows. Reloading the page (F5) starts again from here: nothing is persisted. */
export const DEFAULT_PREFS: TelemetryPrefs = {
  range: '5m',
  axis: 'relative',
  detailTab: 'latency',
};

const DETAIL_TAB_IDS: readonly string[] = ['latency', 'errors', 'saturation', 'events'];

/** Narrows the id a Tabs control reports to a known details tab. */
export function isDetailTab(id: string): id is DetailTabId {
  return DETAIL_TAB_IDS.includes(id);
}

/** How long the summary of a finished load stays in the control, and how long the header indicator keeps it. */
export const SUMMARY_MS = 8000;
export const INDICATOR_END_MS = 4000;
