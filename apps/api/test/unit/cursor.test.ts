/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        cursor.test.ts
 * @description UT-030: parsing of since, limit, lastEventId and Last-Event-ID.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { parseCursor, parseLimit, selectLastEventId } from '../../src/domain/cursor.js';

describe('parseCursor (UT-030)', () => {
  it.each([
    ['0', 0],
    ['1', 1],
    ['900', 900],
    ['999999999999999', 999999999999999],
  ])('accepts %s', (raw, expected) => {
    expect(parseCursor(raw)).toBe(expected);
  });

  it.each([
    '',
    '-1',
    '1.5',
    'abc',
    '1;DROP TABLE tickets',
    ' 1',
    '1 ',
    '+1',
    '1e3',
    '0x10',
    '1000000000000000',
  ])('rejects %j', (raw) => {
    expect(parseCursor(raw)).toBeNull();
  });

  it('rejects non-strings', () => {
    expect(parseCursor(undefined)).toBeNull();
    expect(parseCursor(['1', '2'])).toBeNull();
    expect(parseCursor(5)).toBeNull();
  });
});

describe('parseLimit (UT-030)', () => {
  it('uses the default when absent', () => {
    expect(parseLimit(undefined, 100, 500)).toBe(100);
  });

  it('accepts 1..max and rejects the rest', () => {
    expect(parseLimit('1', 100, 500)).toBe(1);
    expect(parseLimit('500', 100, 500)).toBe(500);
    for (const bad of ['0', '501', '-1', 'x', '', '1.5', '0001000000']) {
      expect(parseLimit(bad, 100, 500), bad).toBeNull();
    }
  });
});

describe('selectLastEventId (UT-030)', () => {
  it('is absent when neither is given', () => {
    expect(selectLastEventId(undefined, undefined)).toEqual({ kind: 'absent' });
  });

  it('reads the query parameter', () => {
    expect(selectLastEventId(undefined, '900')).toEqual({ kind: 'ok', value: 900 });
  });

  it('gives the header precedence over the query', () => {
    expect(selectLastEventId('950', '900')).toEqual({ kind: 'ok', value: 950 });
  });

  it('flags invalid values, even when the other source is valid', () => {
    expect(selectLastEventId('abc', '900')).toEqual({ kind: 'invalid' });
    expect(selectLastEventId(undefined, '-1')).toEqual({ kind: 'invalid' });
    expect(selectLastEventId(undefined, '')).toEqual({ kind: 'invalid' });
  });
});
