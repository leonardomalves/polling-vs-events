/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TicketsPage.tsx
 * @description Single-mode ticket page (/polling and /events): header, KPI strip, ticket table in columns 1 to 8 and the requests-by-kind chart with the explanation in columns 9 to 12.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useReportApiStatus } from '../../lib/apiStatus';
import { PageHeader } from '../../ui';
import { ConnectionStatus } from './ConnectionStatus';
import { HowItWorks } from './HowItWorks';
import { NewTicketButton } from './NewTicketButton';
import { PanelKpis } from './PanelKpis';
import { RequestCounter } from './RequestCounter';
import { TicketTable } from './TicketTable';
import styles from './TicketsPage.module.css';
import { MODE_COPY, ticketsApiStatus, type Mode } from './ticketsView';
import { useTicketsFeed, type TicketsFeedOptions } from './useTicketsFeed';

export interface TicketsPageProps {
  mode: Mode;
  /** Test seams (config, fetch, EventSource); the app passes nothing. */
  options?: TicketsFeedOptions;
}

export function TicketsPage({ mode, options }: TicketsPageProps) {
  // the feeds and counters are per page on purpose: they measure "while the panel is open" (see RequestCounter)
  const page = useTicketsFeed(mode, options);
  const { feed, api, counter, loaded, intervalMs } = page;
  const apiStatus = ticketsApiStatus(feed.state);
  useReportApiStatus(apiStatus.level, apiStatus.label);
  const copy = MODE_COPY[mode];

  return (
    <div className={styles['page']} data-testid={`page-${mode}`} data-entity={mode}>
      <PageHeader
        title={copy.title}
        entity={mode}
        description={copy.endpoint(intervalMs)}
        actions={
          <div className={styles['actions']}>
            <ConnectionStatus state={feed.state} error={feed.error} />
            <NewTicketButton api={api} />
          </div>
        }
      />
      <PanelKpis page={page} layout="page" ticketCount={feed.tickets.length} />
      <div className={styles['body']}>
        <div className={styles['table']}>
          <TicketTable tickets={feed.tickets} loaded={loaded} />
        </div>
        <aside className={styles['side']} aria-label="Resumo do modo">
          <RequestCounter counter={counter} entity={mode} />
          <HowItWorks mode={mode} />
        </aside>
      </div>
    </div>
  );
}
