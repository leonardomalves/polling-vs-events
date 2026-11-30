/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        types.test.ts
 * @description Runtime guards for tickets, pages and SSE payloads (ready, ticket, reset).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { eventFor, makeTicket, page } from '../test/helpers';
import {
  parseReadyData,
  parseResetData,
  parseTicket,
  parseTicketEvent,
  parseTicketPage,
} from './types';

describe('parseTicket', () => {
  it('accepts a contract ticket', () => {
    const t = makeTicket({ id: 'a', version: 2 });
    expect(parseTicket(t)).toEqual(t);
  });

  it.each([
    null,
    'x',
    [],
    {},
    { ...makeTicket({ id: 'a' }), status: 'bogus' },
    { ...makeTicket({ id: 'a' }), priority: 'urgent' },
    { ...makeTicket({ id: 'a' }), version: 0 },
    { ...makeTicket({ id: 'a' }), changeSeq: 1.5 },
    { ...makeTicket({ id: 'a' }), title: 42 },
    { ...makeTicket({ id: 'a' }), id: '' },
  ])('rejects %j', (value) => {
    expect(parseTicket(value)).toBeNull();
  });
});

describe('parseTicketPage', () => {
  it('accepts a page and rejects a malformed one', () => {
    const p = page([makeTicket({ id: 'a' })], 1, true);
    expect(parseTicketPage(p)).toEqual(p);
    expect(parseTicketPage({ items: [{}], cursor: 0, hasMore: false })).toBeNull();
    expect(parseTicketPage({ items: [], cursor: -1, hasMore: false })).toBeNull();
    expect(parseTicketPage({ items: [], cursor: 0, hasMore: 'no' })).toBeNull();
    expect(parseTicketPage(null)).toBeNull();
  });
});

describe('SSE payloads', () => {
  it('parses a ticket event frame', () => {
    const t = makeTicket({ id: 'a', version: 2 });
    expect(parseTicketEvent(eventFor(t))?.ticket).toEqual(t);
  });

  it('rejects malformed ticket events', () => {
    expect(parseTicketEvent('not json')).toBeNull();
    expect(parseTicketEvent('[]')).toBeNull();
    expect(
      parseTicketEvent(
        JSON.stringify({ id: 1, type: 'x', ticket: makeTicket({ id: 'a' }), emittedAt: 1 }),
      ),
    ).toBeNull();
    expect(
      parseTicketEvent(JSON.stringify({ id: 1, type: 'ticket.created', ticket: {}, emittedAt: 1 })),
    ).toBeNull();
  });

  it('parses ready and reset data', () => {
    expect(parseReadyData('{"replay":"replayed","replayed":2,"floor":850}')).toEqual({
      replay: 'replayed',
      replayed: 2,
      floor: 850,
    });
    expect(parseReadyData('{"replay":"x"}')).toBeNull();
    expect(parseResetData('{"reason":"subscriber_gap","cursor":10}')).toEqual({
      reason: 'subscriber_gap',
      cursor: 10,
    });
    expect(parseResetData('{"reason":"other","cursor":10}')).toBeNull();
    expect(parseResetData('oops')).toBeNull();
  });
});
