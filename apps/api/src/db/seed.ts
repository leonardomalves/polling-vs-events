/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        seed.ts
 * @description Deterministic seed: 200 synthetic tickets from a seeded PRNG (mulberry32, seed 42), valid transitions only.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { ALLOWED_TRANSITIONS, PRIORITIES, type Priority, type Status } from '../domain/ticket.js';

export const SEED_DEFAULT_COUNT = 200;
export const SEED_DEFAULT_SEED = 42;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeedTicket {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  /** Status path walked after the insert; every step is a valid RN-007 transition. */
  path: Status[];
}

const SUBJECTS = [
  'Login failure',
  'Slow dashboard',
  'Billing mismatch',
  'Password reset email missing',
  'Export to CSV broken',
  'Timeout on search',
  'Notification delay',
  'Wrong timezone shown',
  'Upload stuck at 99%',
  'Duplicate invoice',
];
const PATHS: Status[][] = [
  [],
  ['in_progress'],
  ['in_progress', 'resolved'],
  ['in_progress', 'resolved', 'closed'],
  ['closed'],
  ['in_progress', 'open'],
];

function uuidFrom(rand: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rand() * 16).toString(16)).join('');
  const variant = ['8', '9', 'a', 'b'][Math.floor(rand() * 4)] ?? '8';
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Pure and deterministic: same (count, seed) always yields the same plan. */
export function buildSeedPlan(count = SEED_DEFAULT_COUNT, seed = SEED_DEFAULT_SEED): SeedTicket[] {
  const rand = mulberry32(seed);
  const plan: SeedTicket[] = [];
  for (let i = 0; i < count; i++) {
    const subject = SUBJECTS[Math.floor(rand() * SUBJECTS.length)] ?? SUBJECTS[0] ?? '';
    const path = PATHS[Math.floor(rand() * PATHS.length)] ?? [];
    plan.push({
      id: uuidFrom(rand),
      title: `${subject} #${i + 1}`,
      description: `Synthetic ticket ${i + 1} for the polling-vs-events lab.`,
      priority: PRIORITIES[Math.floor(rand() * PRIORITIES.length)] ?? 'normal',
      path,
    });
  }
  // guard: the generator must never emit a transition the domain would refuse
  for (const t of plan) {
    let from: Status = 'open';
    for (const to of t.path) {
      if (!ALLOWED_TRANSITIONS[from].includes(to))
        throw new Error('seed produced an invalid transition');
      from = to;
    }
  }
  return plan;
}

/** Inserts the plan; tickets that already exist (same id) are skipped, so re-running is harmless. Returns inserted count. */
export async function seedDatabase(client: pg.Client, plan: SeedTicket[]): Promise<number> {
  let count = 0;
  await client.query('BEGIN');
  try {
    for (const t of plan) {
      const inserted = await client.query(
        "INSERT INTO tickets (id, title, description, status, priority) VALUES ($1,$2,$3,'open',$4) ON CONFLICT (id) DO NOTHING",
        [t.id, t.title, t.description, t.priority],
      );
      if (inserted.rowCount === 0) continue;
      count++;
      for (const status of t.path) {
        await client.query('UPDATE tickets SET status = $2 WHERE id = $1', [t.id, status]);
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return count;
}

async function main(): Promise<void> {
  const url =
    process.env.SEED_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgres://pve_app:pve_app_dev@localhost:5432/pve';
  const count = Number(process.env.SEED_COUNT ?? SEED_DEFAULT_COUNT);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const n = await seedDatabase(client, buildSeedPlan(count));
    process.stdout.write(`seeded ${n} tickets\n`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err: unknown) => {
    process.stderr.write(`seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
