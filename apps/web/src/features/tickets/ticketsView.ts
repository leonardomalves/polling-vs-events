/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticketsView.ts
 * @description Pure presentation data of the ticket pages: copy per mode, labels, connection tone and the API state for the shell.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { formatSeconds } from '../../domain/format';
import type { Ticket } from '../../domain/types';
import type { ClientState } from '../../lib/clientState';

export type Mode = 'polling' | 'events';

export interface ModeCopy {
  /** Page title, e.g. "Modo A · Polling". */
  title: string;
  /** Short name used in the compare panels, e.g. "A · POLLING". */
  short: string;
  /** The endpoint line under the title; the polling interval is part of it. */
  endpoint(intervalMs?: number): string;
  /** What the mechanism does, in three steps. */
  steps: readonly [string, string, string];
}

/** "2 s", "1,5 s", "500 ms": the interval as a person reads it. */
export function formatInterval(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
}

export const MODE_COPY: Record<Mode, ModeCopy> = {
  polling: {
    title: 'Modo A · Polling',
    short: 'A · POLLING',
    endpoint: (intervalMs) =>
      `GET /tickets?since${intervalMs === undefined ? '' : ` a cada ${formatInterval(intervalMs)}`}`,
    steps: [
      'O navegador pergunta ao servidor por mudanças em intervalo fixo, mesmo quando não há nenhuma.',
      'A cada pergunta a API lê o Postgres, e o contador de requisições sobe sozinho.',
      'Se houver mudança, a resposta traz só as linhas novas e o cursor avança.',
    ],
  },
  events: {
    title: 'Modo B · Eventos',
    short: 'B · EVENTOS',
    endpoint: () => 'GET /stream (SSE) · o servidor envia cada mudança',
    steps: [
      'O navegador carrega o snapshot uma vez e abre uma conexão SSE (GET /stream).',
      'Cada escrita é publicada no Redis e a API a repassa pelo stream, sem consultar o banco.',
      'Se a conexão cair, o navegador reconecta e a API reenvia o que faltou.',
    ],
  },
};

/**
 * What polling delivers on average by construction: a change waits for the next poll, so the median is
 * about half the interval and the 95th percentile about 95% of it. A theory line, never a measurement.
 */
export function expectedPollingDelivery(intervalMs: number): { p50Ms: number; p95Ms: number } {
  return { p50Ms: intervalMs / 2, p95Ms: intervalMs * 0.95 };
}

export type Tone = 'ok' | 'attention' | 'critical';

export const CONNECTION_LABELS: Record<ClientState, string> = {
  loading_snapshot: 'Carregando snapshot',
  connecting: 'Conectando ao stream',
  open: 'Conectado',
  reconnecting: 'Reconectando',
  retry_wait: 'Aguardando nova tentativa',
  polling: 'Consultando',
};

export const CONNECTION_TONES: Record<ClientState, Tone> = {
  loading_snapshot: 'attention',
  connecting: 'attention',
  open: 'ok',
  reconnecting: 'attention',
  retry_wait: 'critical',
  polling: 'ok',
};

/** The worse of two API states (the compare page runs two feeds at once). */
export function worstApiStatus(
  a: { level: Tone | 'unknown'; label: string },
  b: { level: Tone | 'unknown'; label: string },
): { level: Tone | 'unknown'; label: string } {
  const rank = { ok: 0, unknown: 1, attention: 2, critical: 3 } as const;
  return rank[b.level] > rank[a.level] ? b : a;
}

/** The API state shown in the shell, derived from the connection state of the active feed. */
export function ticketsApiStatus(state: ClientState): { level: Tone | 'unknown'; label: string } {
  switch (state) {
    case 'open':
    case 'polling':
      return { level: 'ok', label: 'API respondendo' };
    case 'reconnecting':
      return { level: 'attention', label: 'Reconectando à API' };
    case 'retry_wait':
      return { level: 'critical', label: 'API sem resposta' };
    default:
      return { level: 'unknown', label: 'Conectando à API' };
  }
}

export const STATUS_LABEL: Record<Ticket['status'], string> = {
  open: 'Aberto',
  in_progress: 'Em andamento',
  resolved: 'Resolvido',
  closed: 'Fechado',
};

export const PRIORITY_LABEL: Record<Ticket['priority'], string> = {
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
};

export function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString('pt-BR');
}

/**
 * Message for the live region when rows are new or newer than the baseline; null when nothing changed.
 * `previous` maps ticket id to the last version seen.
 */
export function describeChanges(
  tickets: readonly Ticket[],
  previous: ReadonlyMap<string, number>,
): { message: string; ids: readonly string[] } | null {
  const changed = tickets.filter((t) => (previous.get(t.id) ?? 0) < t.version);
  const first = changed[0];
  if (first === undefined) return null;
  return {
    message:
      changed.length === 1
        ? `Ticket novo ou atualizado: ${first.title}`
        : `${changed.length} tickets novos ou atualizados`,
    ids: changed.map((t) => t.id),
  };
}

export type PanelLayout = 'compare' | 'page';

export function samplesText(count: number): string {
  return count === 1 ? '1 amostra' : `${count} amostras`;
}

/**
 * The context lines of the two delivery cards. In polling mode they carry the theoretical expectation
 * (labelled "teórico") next to the measurement; the compare layout is narrower, so it keeps one fact per line.
 */
export function deliveryContexts(input: {
  layout: PanelLayout;
  mode: Mode;
  intervalMs: number | undefined;
  count: number;
}): { p50: string; p95: string } {
  const { layout, mode, intervalMs, count } = input;
  const samples = samplesText(count);
  if (mode !== 'polling' || intervalMs === undefined) return { p50: samples, p95: samples };
  const expected = expectedPollingDelivery(intervalMs);
  const p50 = `teórico ≈ ${formatSeconds(expected.p50Ms / 1000).text}`;
  const p95 = `teórico ≈ ${formatSeconds(expected.p95Ms / 1000).text}`;
  return layout === 'compare'
    ? { p50, p95: samples }
    : { p50: `${samples} · ${p50}`, p95: `${samples} · ${p95}` };
}
