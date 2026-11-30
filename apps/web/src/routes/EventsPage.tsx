/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        EventsPage.tsx
 * @description Mode B page (/events): the ticket panel fed by one SSE connection.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo } from 'react';
import { Dashboard } from '../components/Dashboard';
import { createApi } from '../lib/api';
import { config } from '../lib/config';
import { useRequestCounter } from '../lib/requestCounter';
import { useTicketsEvents } from '../lib/useTicketsEvents';

export function EventsPage() {
  const counter = useRequestCounter();
  const api = useMemo(
    () => createApi({ baseUrl: config.apiBaseUrl, onRequest: counter.increment }),
    [counter],
  );
  const feed = useTicketsEvents({
    api,
    snapshotLimit: config.snapshotLimit,
    resetJitterMs: config.resetJitterMs,
    resyncSeconds: config.eventsResyncSeconds,
  });
  return (
    <Dashboard
      mode="events"
      feed={feed}
      api={api}
      counter={counter}
      description="O navegador abre uma conexão SSE e o servidor envia cada mudança quando ela acontece. Depois do carregamento inicial, o contador só sobe quando você cria um ticket."
    />
  );
}
