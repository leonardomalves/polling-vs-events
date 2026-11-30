/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Dashboard.tsx
 * @description Layout shared by both pages: mode badge, connection status, request counter, demo button and table.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useRef } from 'react';
import type { Api } from '../lib/api';
import type { ClientState } from '../lib/clientState';
import type { RequestCounter as Counter } from '../lib/requestCounter';
import { useDeliveryStats } from '../lib/useDeliveryStats';
import type { TicketsFeed } from '../lib/useTicketsPolling';
import { DeliveryScoreboard } from './DeliveryScoreboard';
import { ConnectionStatus } from './ConnectionStatus';
import { ModeBadge, type ModeBadgeProps } from './ModeBadge';
import { NewTicketButton } from './NewTicketButton';
import { RequestCounter } from './RequestCounter';
import { TicketTable } from './TicketTable';

export interface DashboardProps {
  mode: ModeBadgeProps['mode'];
  intervalMs?: number;
  feed: TicketsFeed;
  api: Api;
  counter: Counter;
  description: string;
}

export function Dashboard({ mode, intervalMs, feed, api, counter, description }: DashboardProps) {
  // "loaded" turns true after the first snapshot and stays true (a later reset reloads silently)
  const everLoaded = useRef(false);
  const state: ClientState = feed.state;
  const delivery = useDeliveryStats(feed.tickets, state);
  if (state !== 'loading_snapshot') everLoaded.current = true;

  return (
    <div className="dashboard" data-testid={`page-${mode}`}>
      <header className="dashboard-head">
        <h1>Painel de tickets</h1>
        <ModeBadge mode={mode} {...(intervalMs === undefined ? {} : { intervalMs })} />
        <ConnectionStatus state={state} error={feed.error} />
      </header>
      <p className="lead">{description}</p>
      <div className="toolbar">
        <NewTicketButton api={api} />
        <RequestCounter counter={counter} />
      </div>
      <DeliveryScoreboard feed={delivery} />
      <TicketTable tickets={feed.tickets} loaded={everLoaded.current} />
    </div>
  );
}
