/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetryPrefs.test.ts
 * @description Tests of the session preferences definitions.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, INDICATOR_END_MS, SUMMARY_MS, isDetailTab } from './telemetryPrefs';

describe('telemetry session preferences', () => {
  it('start at 5 minutes, relative axis and the latency tab', () => {
    expect(DEFAULT_PREFS).toEqual({ range: '5m', axis: 'relative', detailTab: 'latency' });
  });

  it('recognises only the four details tabs', () => {
    for (const id of ['latency', 'errors', 'saturation', 'events'])
      expect(isDetailTab(id)).toBe(true);
    for (const id of ['', 'memory', 'Latency', 'constructor']) expect(isDetailTab(id)).toBe(false);
  });

  it('the header indicator drops the finished load before the control drops its summary', () => {
    expect(INDICATOR_END_MS).toBeGreaterThan(0);
    expect(INDICATOR_END_MS).toBeLessThan(SUMMARY_MS);
  });
});
