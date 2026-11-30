/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        pollingInterval.test.ts
 * @description UT-053: default 2000, limits 250 and 60000, invalid values fall back with a warning.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { parsePollingInterval, parseStrictInt } from './pollingInterval';

describe('parsePollingInterval (UT-053)', () => {
  it.each([undefined, '', '   '])('defaults to 2000 without warning for %j', (raw) => {
    expect(parsePollingInterval(raw)).toEqual({ value: 2000 });
  });

  it.each([
    ['250', 250],
    ['2000', 2000],
    ['5000', 5000],
    ['60000', 60000],
    [' 3000 ', 3000],
  ])('accepts %s', (raw, expected) => {
    expect(parsePollingInterval(raw)).toEqual({ value: expected });
  });

  it.each(['249', '100', '60001', '0', 'abc', '-500', '2.5', '2e3', '2000ms', '99999999999'])(
    'falls back to 2000 with a warning for %s',
    (raw) => {
      const result = parsePollingInterval(raw);
      expect(result.value).toBe(2000);
      expect(result.warning).toContain('VITE_POLLING_INTERVAL_MS');
    },
  );
});

describe('parseStrictInt', () => {
  it('accepts digits only', () => {
    expect(parseStrictInt('42')).toBe(42);
    expect(parseStrictInt('4 2')).toBeNull();
    expect(parseStrictInt('')).toBeNull();
  });
});
