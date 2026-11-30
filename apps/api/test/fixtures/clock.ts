/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        clock.ts
 * @description Controllable clock for time-dependent domain tests.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export class FakeClock {
  constructor(private current = 0) {}

  now = (): number => this.current;

  advance(ms: number): void {
    this.current += ms;
  }
}
