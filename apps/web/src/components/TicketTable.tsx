/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TicketTable.tsx
 * @description Accessible ticket table; new or changed rows are announced through an aria-live region.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useRef, useState } from 'react';
import type { Ticket } from '../domain/types';

export const MAX_VISIBLE_ROWS = 200;

export interface TicketTableProps {
  tickets: readonly Ticket[];
  /** False while the first snapshot is loading; the first loaded list is the baseline and is not announced. */
  loaded: boolean;
}

const STATUS_LABEL: Record<Ticket['status'], string> = {
  open: 'Aberto',
  in_progress: 'Em andamento',
  resolved: 'Resolvido',
  closed: 'Fechado',
};

const PRIORITY_LABEL: Record<Ticket['priority'], string> = {
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString('pt-BR');
}

export function TicketTable({ tickets, loaded }: TicketTableProps) {
  const known = useRef<Map<string, number> | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!loaded) return;
    const next = new Map(tickets.map((t) => [t.id, t.version]));
    const previous = known.current;
    known.current = next;
    if (previous === null) return;
    const changed = tickets.filter((t) => (previous.get(t.id) ?? 0) < t.version);
    if (changed.length === 0) return;
    const first = changed[0];
    setAnnouncement(
      changed.length === 1 && first !== undefined
        ? `Ticket novo ou atualizado: ${first.title}`
        : `${changed.length} tickets novos ou atualizados`,
    );
    setFresh(new Set(changed.map((t) => t.id)));
    const timer = setTimeout(() => setFresh(new Set()), 2500);
    return () => clearTimeout(timer);
  }, [tickets, loaded]);

  const visible = tickets.slice(0, MAX_VISIBLE_ROWS);

  return (
    <section aria-labelledby="tickets-title" className="tickets">
      <h2 id="tickets-title">
        Tickets (<span data-testid="ticket-count">{tickets.length}</span>)
      </h2>
      <p className="sr-only" role="status" aria-live="polite" data-testid="live-announcement">
        {announcement}
      </p>
      {tickets.length === 0 ? (
        <p className="empty" data-testid="ticket-empty">
          {loaded ? 'Nenhum ticket ainda. Crie um com o botão acima.' : 'Carregando tickets...'}
        </p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela de tickets">
          <table data-testid="ticket-table">
            <caption className="sr-only">
              Tickets ordenados do mais recente para o mais antigo
            </caption>
            <thead>
              <tr>
                <th scope="col">Título</th>
                <th scope="col">Status</th>
                <th scope="col">Prioridade</th>
                <th scope="col" className="num">
                  Versão
                </th>
                <th scope="col" className="num">
                  Seq
                </th>
                <th scope="col">Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((t) => (
                <tr
                  key={t.id}
                  data-testid="ticket-row"
                  data-ticket-id={t.id}
                  data-version={t.version}
                  data-fresh={fresh.has(t.id) ? 'true' : undefined}
                >
                  <th scope="row" className="title-cell">
                    {t.title}
                  </th>
                  <td>{STATUS_LABEL[t.status]}</td>
                  <td>{PRIORITY_LABEL[t.priority]}</td>
                  <td className="num">{t.version}</td>
                  <td className="num">{t.changeSeq}</td>
                  <td>
                    <time dateTime={t.updatedAt}>{formatTime(t.updatedAt)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tickets.length > MAX_VISIBLE_ROWS ? (
        <p className="empty" data-testid="ticket-truncated">
          Mostrando os {MAX_VISIBLE_ROWS} mais recentes de {tickets.length}.
        </p>
      ) : null}
    </section>
  );
}
