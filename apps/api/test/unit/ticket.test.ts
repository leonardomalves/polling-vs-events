/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticket.test.ts
 * @description UT-040 and UT-041: ticket validation schemas, RN-007 transition matrix and event validation.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import {
  canTransition,
  isUuid,
  parseTicketEvent,
  STATUSES,
  validateCreate,
  validateUpdate,
  type Status,
} from '../../src/domain/ticket.js';
import { makeEvent } from '../fixtures/factories.js';

describe('validateCreate (UT-040)', () => {
  it('applies defaults', () => {
    expect(validateCreate({ title: 'x' })).toEqual({
      ok: true,
      value: { title: 'x', description: '', status: 'open', priority: 'normal' },
    });
  });

  it.each([
    [1, true],
    [120, true],
    [0, false],
    [121, false],
  ])('title length %i accepted=%s', (len, accepted) => {
    expect(validateCreate({ title: 'a'.repeat(len) }).ok).toBe(accepted);
  });

  it('counts code points, not UTF-16 units', () => {
    expect(validateCreate({ title: '😀'.repeat(120) }).ok).toBe(true);
    expect(validateCreate({ title: '😀'.repeat(121) }).ok).toBe(false);
  });

  it.each([
    [0, true],
    [2000, true],
    [2001, false],
  ])('description length %i accepted=%s', (len, accepted) => {
    expect(validateCreate({ title: 't', description: 'a'.repeat(len) }).ok).toBe(accepted);
  });

  it('rejects unknown fields, bad enums, NUL and non-objects', () => {
    expect(validateCreate({ title: 't', extra: 1 }).ok).toBe(false);
    expect(validateCreate({ title: 't', status: 'done' }).ok).toBe(false);
    expect(validateCreate({ title: 't', priority: 'urgent' }).ok).toBe(false);
    expect(validateCreate({ title: 'a\u0000b' }).ok).toBe(false);
    expect(validateCreate({}).ok).toBe(false);
    expect(validateCreate(null).ok).toBe(false);
    expect(validateCreate([]).ok).toBe(false);
    expect(validateCreate({ title: 5 }).ok).toBe(false);
  });

  it('reports the field path of every error', () => {
    const r = validateCreate({ title: '', priority: 'x', nope: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.errors.map((e) => e.path).sort()).toEqual([
        'body.nope',
        'body.priority',
        'body.title',
      ]);
  });
});

describe('validateUpdate (UT-040)', () => {
  it('requires at least one property and rejects unknown ones', () => {
    expect(validateUpdate({}).ok).toBe(false);
    expect(validateUpdate({ id: 'x' }).ok).toBe(false);
  });

  it('accepts partial updates and expectedVersion', () => {
    expect(validateUpdate({ priority: 'high', expectedVersion: 3 })).toEqual({
      ok: true,
      value: { priority: 'high', expectedVersion: 3 },
    });
  });

  it.each([0, -1, 1.5, '2', null])('rejects expectedVersion %j', (v) => {
    expect(validateUpdate({ expectedVersion: v }).ok).toBe(false);
  });

  it('applies the same limits as creation', () => {
    expect(validateUpdate({ title: '' }).ok).toBe(false);
    expect(validateUpdate({ description: 'a'.repeat(2001) }).ok).toBe(false);
    expect(validateUpdate({ status: 'x' }).ok).toBe(false);
  });
});

describe('status transitions (UT-041, RN-007)', () => {
  const valid: Array<[Status, Status]> = [
    ['open', 'in_progress'],
    ['open', 'closed'],
    ['in_progress', 'resolved'],
    ['in_progress', 'open'],
    ['in_progress', 'closed'],
    ['resolved', 'closed'],
    ['resolved', 'open'],
  ];

  it.each(valid)('%s -> %s is valid', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it('every pair outside RN-007 is invalid, except staying on the same status', () => {
    const key = (a: string, b: string) => `${a}>${b}`;
    const validSet = new Set(valid.map(([a, b]) => key(a, b)));
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        const expected = from === to || validSet.has(key(from, to));
        expect(canTransition(from, to), key(from, to)).toBe(expected);
      }
    }
  });

  it('closed is terminal', () => {
    for (const to of STATUSES) expect(canTransition('closed', to)).toBe(to === 'closed');
  });
});

describe('parseTicketEvent', () => {
  it('accepts a well-formed event', () => {
    const e = makeEvent(7);
    expect(parseTicketEvent(JSON.parse(JSON.stringify(e)))).toEqual(e);
  });

  it('rejects malformed events', () => {
    const good = JSON.parse(JSON.stringify(makeEvent(7))) as Record<string, unknown>;
    const bad: unknown[] = [
      null,
      'x',
      [],
      {},
      { ...good, id: 0 },
      { ...good, id: 8 }, // id differs from ticket.changeSeq
      { ...good, type: 'ticket.deleted' },
      { ...good, emittedAt: 'now' },
      { ...good, ticket: { ...(good.ticket as object), id: 'not-a-uuid' } },
      { ...good, ticket: { ...(good.ticket as object), status: 'done' } },
      { ...good, ticket: { ...(good.ticket as object), title: '' } },
      { ...good, ticket: { ...(good.ticket as object), createdAt: 'garbage' } },
      { ...good, ticket: undefined },
    ];
    for (const b of bad) expect(parseTicketEvent(b)).toBeNull();
  });
});

describe('isUuid', () => {
  it('validates the canonical form only', () => {
    expect(isUuid('0b6c3c1e-1f8e-4b0e-9e53-5f7c1c3b2a10')).toBe(true);
    expect(isUuid('0b6c3c1e1f8e4b0e9e535f7c1c3b2a10')).toBe(false);
    expect(isUuid("0b6c3c1e-1f8e-4b0e-9e53-5f7c1c3b2a1'")).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});
