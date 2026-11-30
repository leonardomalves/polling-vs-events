/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        compareView.ts
 * @description View-model of the benchmark reference card: formats the versioned benchmark-reference.json into rows, highlight and metadata, kept apart from live values.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { formatSeconds } from '../../domain/format';
import reference from './benchmark-reference.json';

type Reference = typeof reference;

const LOCALE = 'pt-BR';

const nf = (value: number, fraction: number): string =>
  new Intl.NumberFormat(LOCALE, {
    maximumFractionDigits: fraction,
    minimumFractionDigits: fraction,
  }).format(value);

const ms = (value: number | null): string =>
  value === null ? '—' : formatSeconds(value / 1000).text;
const perSecond = (value: number | null): string => (value === null ? '—' : nf(value, 1));
const percent = (value: number | null): string => (value === null ? '—' : `${nf(value, 1)} %`);
const millis = (value: number | null): string => (value === null ? '—' : `${nf(value, 1)} ms`);

export interface ReferenceRow {
  id: string;
  label: string;
  polling: string;
  events: string;
  /** Short note shown as a tooltip (what the number means and where it was measured). */
  hint: string;
}

export interface ReferenceView {
  /** Headline: the median reduction of database queries per second between the modes. */
  reduction: string;
  /** Verdict of the requirements the benchmark checks, e.g. "RNF-001 a RNF-003: aprovados". */
  verdict: string;
  rows: ReferenceRow[];
  date: string;
  commit: string;
  params: string;
  hardware: string;
  /** Repository path of the full report. */
  reportPath: string;
  reportHref: string;
}

/** DD/MM/AAAA, HH:mm in Brasília time (the documents of the project use that zone). */
export function formatReportDate(iso: string | null): string {
  if (iso === null) return 'data não informada';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'data não informada';
  const text = new Intl.DateTimeFormat(LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(date);
  return `${text.replace(', ', ' ')} (Brasília)`;
}

function verdictText(verdicts: Record<string, string>): string {
  const entries = Object.entries(verdicts);
  if (entries.length === 0) return 'sem veredito';
  const names = entries.map(([name]) => name).sort();
  const allPass = entries.every(([, value]) => value === 'PASS');
  const range = names.length > 1 ? `${names[0]} a ${names[names.length - 1]}` : (names[0] ?? '');
  return allPass ? `${range}: aprovados` : `${range}: ver o relatório`;
}

function paramsText(p: Reference['params']): string {
  const parts: string[] = [];
  if (p.clients !== null) parts.push(`${new Intl.NumberFormat(LOCALE).format(p.clients)} clientes`);
  if (p.writesPerSecond !== null) parts.push(`${p.writesPerSecond} escritas/s`);
  if (p.pollIntervalMs !== null) parts.push(`polling a cada ${nf(p.pollIntervalMs / 1000, 0)} s`);
  if (p.durationSeconds !== null)
    parts.push(`${p.durationSeconds} s${p.repeats === null ? '' : ` × ${p.repeats} repetições`}`);
  return parts.join(' · ');
}

function hardwareText(h: Reference['hardware']): string {
  const cpu = (h.cpuModel ?? 'CPU não informada')
    .replace(/\(R\)|\(TM\)/g, '')
    .replace(/\s+CPU\s+@/, ' @');
  const parts = [cpu.replace(/\s+/g, ' ').trim()];
  if (h.cpuCount !== null) parts.push(`${h.cpuCount} núcleos lógicos`);
  if (h.os !== null) parts.push(h.os.split(';')[0] ?? h.os);
  return parts.join(' · ');
}

/** Builds the card content. Pure: the same JSON always gives the same view. */
export function buildReferenceView(ref: Reference = reference): ReferenceView {
  const { polling, events } = ref.modes;
  return {
    reduction: percent(ref.reductionPercent),
    verdict: verdictText(ref.verdicts),
    rows: [
      {
        id: 'queries',
        label: 'Queries/s no banco',
        polling: perSecond(polling.queriesPerSecond),
        events: perSecond(events.queriesPerSecond),
        hint: 'Mediana das repetições válidas, lida do Postgres (db_queries_total).',
      },
      {
        id: 'delivery',
        label: 'Entrega p95',
        polling: ms(polling.deliveryP95Ms),
        events: ms(events.deliveryP95Ms),
        hint: 'Da escrita ao recebimento no cliente, medida pelos clientes do benchmark.',
      },
      {
        id: 'db-cpu',
        label: 'CPU do banco',
        polling: percent(polling.dbCpuPercent),
        events: percent(events.dbCpuPercent),
        hint: 'Média do contêiner do Postgres, em % de um núcleo.',
      },
      {
        id: 'api-cpu',
        label: 'CPU da API',
        polling: percent(polling.apiCpuPercent),
        events: percent(events.apiCpuPercent),
        hint: 'Média do contêiner da API, em % de um núcleo. No modo eventos o custo se desloca do banco para a API.',
      },
      {
        id: 'writer',
        label: 'p95 da escrita (k6)',
        polling: millis(polling.writerP95Ms),
        events: millis(events.writerP95Ms),
        hint: 'Latência do POST /tickets medida pelo k6, que gera as escritas do benchmark.',
      },
    ],
    date: formatReportDate(ref.generatedAt),
    commit: ref.gitSha === null ? 'commit não informado' : ref.gitSha.slice(0, 7),
    params: paramsText(ref.params),
    hardware: hardwareText(ref.hardware),
    reportPath: 'results/example-report.md',
    reportHref:
      'https://github.com/leonardomalves/polling-vs-events/blob/main/results/example-report.md',
  };
}
