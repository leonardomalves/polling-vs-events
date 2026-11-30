/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ComparePanel.tsx
 * @description One side of the comparison: sub-header with the mode and the connection state, KPI strip and the compact ticket table, all fed by its own transport.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ConnectionStatus } from '../tickets/ConnectionStatus';
import { ModeBadge } from '../tickets/ModeBadge';
import { PanelKpis } from '../tickets/PanelKpis';
import { TicketTable } from '../tickets/TicketTable';
import { MODE_COPY } from '../tickets/ticketsView';
import type { TicketsPageFeed } from '../tickets/useTicketsFeed';
import styles from './ComparePanel.module.css';

export function ComparePanel({ page }: { page: TicketsPageFeed }) {
  const { mode, feed, loaded, intervalMs } = page;
  const copy = MODE_COPY[mode];
  return (
    <section
      className={styles['panel']}
      aria-label={copy.title}
      data-testid={`panel-${mode}`}
      data-entity={mode}
    >
      <header className={styles['head']}>
        <ModeBadge mode={mode} />
        <p className={styles['endpoint']} title={copy.endpoint(intervalMs)}>
          {copy.endpoint(intervalMs)}
        </p>
        <p className={styles['count']} aria-hidden="true">
          {feed.tickets.length} tickets
        </p>
        <ConnectionStatus state={feed.state} error={feed.error} />
      </header>
      <PanelKpis page={page} layout="compare" ticketCount={feed.tickets.length} />
      <div className={styles['table']}>
        <TicketTable
          tickets={feed.tickets}
          loaded={loaded}
          compact
          headingHidden
          name={`Tabela de tickets do ${mode === 'polling' ? 'polling' : 'modo eventos'}`}
        />
      </div>
    </section>
  );
}
