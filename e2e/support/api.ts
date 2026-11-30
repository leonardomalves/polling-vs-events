/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        api.ts
 * @description Test helpers that talk to the API and Redis directly, outside the browser under test.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const API_URL = process.env['E2E_API_URL'] ?? 'http://localhost:3000';
export const REDIS_CONTAINER = process.env['E2E_REDIS_CONTAINER'] ?? 'pve-redis';
export const EVENTS_CHANNEL = process.env['E2E_EVENTS_CHANNEL'] ?? 'tickets.changed';

export interface ApiTicket {
  id: string;
  title: string;
  version: number;
  changeSeq: number;
  [key: string]: unknown;
}

/** Creates a ticket straight through the API (the browser is not involved). */
export async function createTicket(title: string): Promise<ApiTicket> {
  const res = await fetch(`${API_URL}/tickets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (res.status !== 201) throw new Error(`POST /tickets answered ${res.status}`);
  return (await res.json()) as ApiTicket;
}

/** Publishes a raw message on the events channel, as if the API had done it (E2E-003). */
export async function publishRaw(message: unknown): Promise<void> {
  await run('docker', [
    'exec',
    REDIS_CONTAINER,
    'redis-cli',
    'PUBLISH',
    EVENTS_CHANNEL,
    JSON.stringify(message),
  ]);
}

/** Unique title so that parallel or repeated runs never collide. */
export function uniqueTitle(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Makes sure the API holds at least `count` tickets, creating the missing ones (the snapshot shows 100). */
export async function ensureTickets(count: number): Promise<void> {
  const res = await fetch(`${API_URL}/tickets?limit=${count}`);
  if (!res.ok) throw new Error(`GET /tickets answered ${res.status}`);
  const page = (await res.json()) as { items: unknown[] };
  for (let i = page.items.length; i < count; i++) await createTicket(uniqueTitle('layout seed'));
}
