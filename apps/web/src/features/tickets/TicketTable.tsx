/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TicketTable.tsx
 * @description Accessible ticket table on the shared data table; new or changed rows are announced through a polite live region.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { Ticket } from '../../domain/types';
import { DataTable, type DataColumn } from '../../ui';
import styles from './TicketTable.module.css';
import { PRIORITY_LABEL, STATUS_LABEL, describeChanges, formatTime } from './ticketsView';

export const MAX_VISIBLE_ROWS = 200;

export interface TicketTableProps {
  tickets: readonly Ticket[];
  /** Four columns instead of six, for the half-width panels of the compare page. */
  compact?: boolean;
  /** The visible count lives elsewhere (the panel header); the heading stays for assistive technology. */
  headingHidden?: boolean;
  /** Accessible name of the table region (two tables on one page need two names). */
  name?: string;
  /** False while the first snapshot is loading; the first loaded list is the baseline and is not announced. */
  loaded: boolean;
}

const COLUMNS: readonly DataColumn<Ticket>[] = [
  { key: 'title', header: 'Título', cell: (t) => t.title, rowHeader: true, truncate: true },
  { key: 'status', header: 'Status', cell: (t) => STATUS_LABEL[t.status] },
  { key: 'priority', header: 'Prioridade', cell: (t) => PRIORITY_LABEL[t.priority] },
  { key: 'version', header: 'Versão', cell: (t) => t.version, align: 'end', mono: true },
  { key: 'seq', header: 'Seq', cell: (t) => t.changeSeq, align: 'end', mono: true },
  {
    key: 'updated',
    header: 'Atualizado',
    cell: (t) => <time dateTime={t.updatedAt}>{formatTime(t.updatedAt)}</time>,
    mono: true,
  },
];

const COMPACT_KEYS: ReadonlySet<string> = new Set(['title', 'status', 'priority', 'updated']);

export function TicketTable({
  tickets,
  loaded,
  compact = false,
  headingHidden = false,
  name = 'Tabela de tickets',
}: TicketTableProps) {
  const headingId = useId();
  const known = useRef<Map<string, number> | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!loaded) return;
    const next = new Map(tickets.map((t) => [t.id, t.version]));
    const previous = known.current;
    known.current = next;
    if (previous === null) return;
    const change = describeChanges(tickets, previous);
    if (change === null) return;
    setAnnouncement(change.message);
    setFresh(new Set(change.ids));
    const timer = setTimeout(() => setFresh(new Set()), 2500);
    return () => clearTimeout(timer);
  }, [tickets, loaded]);

  return (
    <section aria-labelledby={headingId} className={styles['section']}>
      <h2 id={headingId} className={headingHidden ? 'sr-only' : styles['heading']}>
        Tickets (
        <span className={styles['count']} data-testid="ticket-count">
          {tickets.length}
        </span>
        )
      </h2>
      <p className="sr-only" role="status" aria-live="polite" data-testid="live-announcement">
        {announcement}
      </p>
      <DataTable
        columns={compact ? COLUMNS.filter((c) => COMPACT_KEYS.has(c.key)) : COLUMNS}
        rows={tickets}
        rowKey={(t) => t.id}
        caption="Tickets ordenados do mais recente para o mais antigo"
        captionHidden
        label={name}
        maxRows={MAX_VISIBLE_ROWS}
        truncationNote={(shown, total) => `Mostrando os ${shown} mais recentes de ${total}.`}
        empty={
          <p className={styles['empty']} data-testid="ticket-empty">
            {loaded ? 'Nenhum ticket ainda. Crie um com o botão acima.' : 'Carregando tickets...'}
          </p>
        }
        rowProps={(t) => ({
          'data-ticket-id': t.id,
          'data-version': String(t.version),
          'data-fresh': fresh.has(t.id) ? 'true' : undefined,
        })}
        testId="ticket-table-region"
        tableTestId="ticket-table"
        rowTestId="ticket-row"
        truncatedTestId="ticket-truncated"
      />
    </section>
  );
}
