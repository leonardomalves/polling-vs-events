/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        kind.test.ts
 * @description UT-090: derivation of the kind metric label (RF-014) from HTTP requests and named queries.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { SQL } from '../../src/db/ticketsRepo.js';
import { dbKindFor, deriveHttpKind, KINDS } from '../../src/observability/kind.js';

const base = { hasSince: false, header: undefined } as const;

describe('UT-090: deriveHttpKind', () => {
  it('writes: POST and PATCH on /tickets and /tickets/:id', () => {
    expect(deriveHttpKind({ ...base, method: 'POST', route: '/tickets' })).toBe('write');
    expect(deriveHttpKind({ ...base, method: 'PATCH', route: '/tickets/:id' })).toBe('write');
  });

  it('GET /tickets without since is a snapshot, with since a poll', () => {
    expect(deriveHttpKind({ ...base, method: 'GET', route: '/tickets' })).toBe('snapshot');
    expect(deriveHttpKind({ ...base, method: 'GET', route: '/tickets', hasSince: true })).toBe(
      'poll',
    );
  });

  it('x-pve-kind: resync turns a poll into a resync', () => {
    expect(
      deriveHttpKind({ method: 'GET', route: '/tickets', hasSince: true, header: 'resync' }),
    ).toBe('resync');
  });

  it('ignores invalid, unknown, repeated or mixed-case header values', () => {
    for (const header of [
      'snapshot',
      'poll',
      'write',
      'other',
      'RESYNC',
      'bogus',
      '',
      ['resync', 'x'],
    ]) {
      expect(deriveHttpKind({ method: 'GET', route: '/tickets', hasSince: true, header })).toBe(
        'poll',
      );
      expect(deriveHttpKind({ method: 'GET', route: '/tickets', hasSince: false, header })).toBe(
        'snapshot',
      );
    }
  });

  it('the header never changes a write or another route', () => {
    const header = 'resync';
    expect(deriveHttpKind({ method: 'POST', route: '/tickets', hasSince: true, header })).toBe(
      'write',
    );
    expect(deriveHttpKind({ method: 'GET', route: '/tickets/:id', hasSince: true, header })).toBe(
      'other',
    );
  });

  it('everything else is other', () => {
    for (const [method, route] of [
      ['GET', '/tickets/:id'],
      ['GET', '/healthz'],
      ['GET', '/readyz'],
      ['GET', '/metrics'],
      ['GET', '/stream'],
      ['OPTIONS', '/tickets'],
      ['DELETE', '/tickets/:id'],
      ['GET', undefined],
    ] as const) {
      expect(deriveHttpKind({ ...base, method, route })).toBe('other');
    }
  });

  it('only returns members of the closed list', () => {
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'OPTIONS']) {
      for (const route of ['/tickets', '/tickets/:id', '/x', undefined]) {
        for (const hasSince of [true, false]) {
          for (const header of [undefined, 'resync', 'zzz']) {
            expect(KINDS).toContain(deriveHttpKind({ method, route, hasSince, header }));
          }
        }
      }
    }
  });
});

describe('UT-090: dbKindFor', () => {
  it('maps the named queries of docs/03 7.1', () => {
    expect(dbKindFor('tickets.snapshot')).toBe('snapshot');
    expect(dbKindFor('tickets.list_since')).toBe('poll');
    expect(dbKindFor('tickets.insert')).toBe('write');
    expect(dbKindFor('tickets.update')).toBe('write');
    expect(dbKindFor('tickets.update_probe')).toBe('write');
    expect(dbKindFor('tickets.get_by_id')).toBe('other');
    expect(dbKindFor('cursor.current')).toBe('other');
    expect(dbKindFor('health.ping')).toBe('other');
  });

  it('never produces resync and covers the whole catalog with valid kinds', () => {
    for (const name of Object.keys(SQL)) {
      const kind = dbKindFor(name);
      expect(KINDS).toContain(kind);
      expect(kind).not.toBe('resync');
    }
    expect(dbKindFor('unknown.query')).toBe('other');
  });
});
