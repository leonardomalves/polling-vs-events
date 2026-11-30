/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        sseFrame.test.ts
 * @description UT-010..UT-012: SSE frame serialization (ticket, retry, ready, reset, heartbeat).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import {
  encodeReady,
  encodeReset,
  encodeRetry,
  encodeTicketFrame,
  HEARTBEAT_FRAME,
} from '../../src/domain/sseFrame.js';
import { makeEvent, makeTicket } from '../fixtures/factories.js';

describe('SSE frames', () => {
  it('UT-010: ticket frame has id, event, a single data line and a final blank line', () => {
    const e = makeEvent(951, {
      emittedAt: 1795953609875,
      ticket: makeTicket({ changeSeq: 951, title: 'line\nbreak and "quotes"' }),
    });
    const frame = encodeTicketFrame(e);
    const lines = frame.split('\n');
    expect(lines[0]).toBe('id: 951');
    expect(lines[1]).toBe('event: ticket');
    expect(lines[2]?.startsWith('data: ')).toBe(true);
    expect(lines.slice(3)).toEqual(['', '']); // terminated by a blank line, no stray lines
    expect(frame.endsWith('\n\n')).toBe(true);
    expect(JSON.parse((lines[2] ?? '').slice(6))).toEqual(e);
  });

  it('UT-011: retry frame', () => {
    expect(encodeRetry(2000)).toBe('retry: 2000\n\n');
  });

  it('UT-011: ready frame carries replay, replayed and floor', () => {
    expect(encodeReady({ replay: 'replayed', replayed: 2, floor: 850 })).toBe(
      'event: ready\ndata: {"replay":"replayed","replayed":2,"floor":850}\n\n',
    );
    expect(encodeReady({ replay: 'none', replayed: 0, floor: 0 })).toBe(
      'event: ready\ndata: {"replay":"none","replayed":0,"floor":0}\n\n',
    );
  });

  it('UT-011: reset frame has no id line (must not advance the browser lastEventId)', () => {
    const frame = encodeReset('below_coverage_floor', 900);
    expect(frame).toBe('event: reset\ndata: {"reason":"below_coverage_floor","cursor":900}\n\n');
    expect(frame).not.toMatch(/^id:/m);
    expect(encodeReset('subscriber_gap', 5)).toContain('"reason":"subscriber_gap"');
  });

  it('UT-012: heartbeat is a comment frame properly terminated', () => {
    expect(HEARTBEAT_FRAME).toBe(': hb\n\n');
  });
});
