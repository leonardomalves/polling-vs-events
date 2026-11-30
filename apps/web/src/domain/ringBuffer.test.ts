/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ringBuffer.test.ts
 * @description Circular buffer: capacity cap, order, wraparound and clear; history capacity for 15 minutes.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { describe, expect, it } from 'vitest';
import { RingBuffer } from './ringBuffer';
import { createHistory, historyCapacity, type TelemetryPoint } from './telemetry';

describe('RingBuffer', () => {
  it('keeps insertion order below the cap', () => {
    const b = new RingBuffer<number>(3);
    b.push(1);
    b.push(2);
    expect(b.toArray()).toEqual([1, 2]);
    expect(b.size).toBe(2);
    expect(b.last()).toBe(2);
  });

  it('never grows past the cap and drops the oldest item', () => {
    const b = new RingBuffer<number>(3);
    for (let i = 1; i <= 10; i++) b.push(i);
    expect(b.size).toBe(3);
    expect(b.toArray()).toEqual([8, 9, 10]);
    expect(b.last()).toBe(10);
  });

  it('clears and rejects invalid capacities', () => {
    const b = new RingBuffer<string>(2);
    b.push('a');
    b.clear();
    expect(b.size).toBe(0);
    expect(b.last()).toBeUndefined();
    expect(b.toArray()).toEqual([]);
    expect(() => new RingBuffer(0)).toThrow(RangeError);
    expect(() => new RingBuffer(1.5)).toThrow(RangeError);
  });
});

describe('history capacity', () => {
  it('holds 15 minutes at the 2 s interval (451 points) and stays bounded', () => {
    expect(historyCapacity(2000)).toBe(451);
    expect(historyCapacity(500)).toBe(1801);
    const history = createHistory(2000);
    for (let i = 0; i < 2000; i++) {
      const point = { t: i, v: {}, httpBuckets: null } as unknown as TelemetryPoint;
      history.push(point);
    }
    expect(history.size).toBe(451);
    expect(history.toArray()[0]?.t).toBe(2000 - 451);
  });
});
