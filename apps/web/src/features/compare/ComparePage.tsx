/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ComparePage.tsx
 * @description Home page (/comparacao): the same ticket panel with two transports side by side (polling and SSE), the accumulated requests chart and the benchmark reference card, in one screen.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo } from 'react';
import { createApi } from '../../lib/api';
import { useReportApiStatus } from '../../lib/apiStatus';
import { config as defaultConfig } from '../../lib/config';
import { Info } from 'lucide-react';
import { Icon, PageHeader } from '../../ui';
import { NewTicketButton } from '../tickets/NewTicketButton';
import { ticketsApiStatus, worstApiStatus } from '../tickets/ticketsView';
import { useTicketsFeed, type TicketsFeedOptions } from '../tickets/useTicketsFeed';
import { DemoLoadControl } from '../demo-load/DemoLoadControl';
import { BenchmarkCard } from './BenchmarkCard';
import { CompareChart } from './CompareChart';
import styles from './ComparePage.module.css';
import { ComparePanel } from './ComparePanel';
import { useCounterHistory } from './useCounterHistory';

export interface ComparePageProps {
  /** Test seams (config, fetch, EventSource); the app passes nothing. */
  options?: TicketsFeedOptions;
}

export function ComparePage({ options }: ComparePageProps) {
  const cfg = options?.config ?? defaultConfig;
  // the two panels run side by side, each with its own API client and its own counter
  // the feeds and counters are per page on purpose: they measure "while the panel is open" (see RequestCounter)
  const polling = useTicketsFeed('polling', options);
  const events = useTicketsFeed('events', options);
  const history = useCounterHistory(polling.counter, events.counter);

  // one POST creates the ticket; this client has no counter, so the write belongs to neither panel
  const writeApi = useMemo(
    () =>
      createApi({
        baseUrl: cfg.apiBaseUrl,
        ...(options?.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
      }),
    [cfg.apiBaseUrl, options?.fetchFn],
  );

  const status = worstApiStatus(
    ticketsApiStatus(polling.feed.state),
    ticketsApiStatus(events.feed.state),
  );
  useReportApiStatus(status.level, status.label);

  return (
    <div className={styles['page']} data-testid="page-compare">
      <PageHeader
        title="Polling × Eventos"
        description="Mesmo painel, dois transportes"
        actions={<NewTicketButton api={writeApi} label="Criar ticket nos dois" />}
      />
      <div className={styles['noticeRow']}>
        <p className={styles['notice']} data-testid="compare-notice">
          <Icon icon={Info} size={14} />
          <span>Demonstração ao vivo; a medição oficial é o make bench.</span>
        </p>
        <DemoLoadControl />
      </div>
      <div className={styles['panels']}>
        <ComparePanel page={polling} />
        <ComparePanel page={events} />
      </div>
      <div className={styles['bottom']}>
        <div className={styles['chart']}>
          <CompareChart history={history} intervalMs={cfg.pollingIntervalMs} />
        </div>
        <div className={styles['reference']}>
          <BenchmarkCard />
        </div>
      </div>
    </div>
  );
}
