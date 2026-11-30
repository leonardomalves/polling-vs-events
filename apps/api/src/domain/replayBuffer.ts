/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        replayBuffer.ts
 * @description In-memory replay ring with a coverage floor (ADR 0004); implements ReplayStore.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReplayResult, ReplayStore, TicketEvent } from './ticket.js';

export interface ReplayBufferConfig {
  windowMs: number;
  maxEvents: number;
  overlap: number;
}

export class ReplayBuffer implements ReplayStore {
  private events: TicketEvent[] = []; // sorted by id ascending, no repeated ids
  private floor: number;

  constructor(
    private readonly cfg: ReplayBufferConfig,
    private readonly now: () => number,
    initialFloor: number,
  ) {
    this.floor = initialFloor;
  }

  get coverageFloorId(): number {
    return this.floor;
  }

  get size(): number {
    return this.events.length;
  }

  push(e: TicketEvent): void {
    if (e.id <= this.floor) return; // below the floor nothing is guaranteed anymore
    // ordered insertion: almost always at the end; walks back a few steps if it arrived out of order
    let i = this.events.length;
    while (i > 0 && (this.events[i - 1]?.id ?? 0) > e.id) i--;
    if (i > 0 && this.events[i - 1]?.id === e.id) return; // duplicate
    this.events.splice(i, 0, e);
    this.evict();
  }

  raiseFloor(id: number): void {
    if (id > this.floor) this.floor = id;
    while (this.events.length > 0 && (this.events[0]?.id ?? Infinity) <= this.floor) {
      this.events.shift();
    }
  }

  since(lastId: number): ReplayResult {
    this.evict();
    if (lastId < this.floor) {
      return { kind: 'reset', reason: 'below_coverage_floor', cursor: this.floor };
    }
    const from = lastId - this.cfg.overlap;
    return { kind: 'replay', events: this.events.filter((e) => e.id > from) };
  }

  private evict(): void {
    const cutoff = this.now() - this.cfg.windowMs;
    for (;;) {
      const oldest = this.events[0];
      if (oldest === undefined) return;
      if (!(this.events.length > this.cfg.maxEvents || oldest.emittedAt < cutoff)) return;
      this.events.shift();
      if (oldest.id > this.floor) this.floor = oldest.id;
    }
  }
}
