/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        delivery.test.ts
 * @description IT-005: an event reaches the SSE client in under 1 s after POST (isolated timing test).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SseClient } from '../../helpers/sseClient.js';
import { resetTickets, startApp, type TestApp } from '../../helpers/stack.js';

let app: TestApp;
let client: SseClient | undefined;

beforeEach(async () => {
  await resetTickets();
  app = await startApp();
});

afterEach(async () => {
  client?.close();
  await app.stop();
});

describe('delivery latency', () => {
  it('IT-005: the event arrives in < 1 s after the POST (measured, with margin over the criterion)', async () => {
    client = await SseClient.connect(`${app.baseUrl}/stream?lastEventId=0`);
    await client.nextEvent('ready');
    const samples: number[] = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const res = await app.post('/tickets', { title: `latency ${i}` });
      expect(res.status).toBe(201);
      const frame = await client.nextEvent('ticket', 1000);
      samples.push(performance.now() - started);
      expect(JSON.parse(frame.data ?? '').ticket.title).toBe(`latency ${i}`);
    }
    // recorded for the test report; the assertion keeps the documented 1 s criterion
    process.stdout.write(`IT-005 delivery ms: ${samples.map((s) => s.toFixed(1)).join(', ')}\n`);
    expect(Math.max(...samples)).toBeLessThan(1000);
  });
});
