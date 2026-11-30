/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        seed.ts
 * @description Deterministic synthetic tickets (mulberry32, seed 42) and the TRUNCATE-and-seed step run before each repetition.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { PgAdmin } from './samplers/pgStats.js';

export const SEED = 42;

export type SeedStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type SeedPriority = 'low' | 'normal' | 'high';

export interface SeedTicket {
  title: string;
  description: string;
  status: SeedStatus;
  priority: SeedPriority;
}

/** mulberry32 PRNG: returns a function producing floats in [0, 1). */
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

const SUBJECTS = [
  'Falha no login',
  'Erro ao exportar relatório',
  'Lentidão no painel',
  'Dúvida sobre fatura',
  'Solicitação de acesso',
  'Notificação duplicada',
  'Integração fora do ar',
  'Ajuste de permissão',
  'Campo obrigatório ausente',
  'Timeout na busca',
];

const STATUSES: readonly SeedStatus[] = ['open', 'in_progress', 'resolved', 'closed'];
const STATUS_WEIGHTS = [0.4, 0.3, 0.2, 0.1];
const PRIORITIES: readonly SeedPriority[] = ['low', 'normal', 'high'];
const PRIORITY_WEIGHTS = [0.25, 0.55, 0.2];

function pickWeighted<T>(items: readonly T[], weights: readonly number[], r: number): T {
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    acc += weights[i] ?? 0;
    if (r < acc) return items[i] as T;
  }
  return items[items.length - 1] as T;
}

/** Generates `count` tickets; the same `count` and `seed` always produce the same list. */
export function generateSeedTickets(count: number, seed: number = SEED): SeedTicket[] {
  const rand = mulberry32(seed);
  const out: SeedTicket[] = [];
  for (let i = 1; i <= count; i++) {
    const subject = SUBJECTS[Math.floor(rand() * SUBJECTS.length)] as string;
    const status = pickWeighted(STATUSES, STATUS_WEIGHTS, rand());
    const priority = pickWeighted(PRIORITIES, PRIORITY_WEIGHTS, rand());
    const description = rand() < 0.3 ? '' : `Chamado sintético ${i} (${subject.toLowerCase()}).`;
    out.push({ title: `${subject} #${i}`, description, status, priority });
  }
  return out;
}

const CHUNK = 5000;

/** `TRUNCATE tickets` and insert the seed rows as the administrative role (triggers and defaults assign version and change_seq). */
export async function seedDatabase(admin: PgAdmin, count: number): Promise<void> {
  await admin.query('TRUNCATE TABLE tickets');
  const tickets = generateSeedTickets(count);
  for (let i = 0; i < tickets.length; i += CHUNK) {
    const part = tickets.slice(i, i + CHUNK);
    await admin.query(
      `INSERT INTO tickets (title, description, status, priority)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])`,
      [
        part.map((t) => t.title),
        part.map((t) => t.description),
        part.map((t) => t.status),
        part.map((t) => t.priority),
      ],
    );
  }
}

/** Current (id, version) pairs of every ticket, used by the chaos convergence check. */
export async function readTicketVersions(admin: PgAdmin): Promise<Array<[string, number]>> {
  const r = await admin.query<{ id: string; version: number }>('SELECT id, version FROM tickets');
  return r.rows.map((row) => [row.id, Number(row.version)]);
}
