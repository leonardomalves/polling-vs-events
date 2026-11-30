/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        PollingPage.tsx
 * @description Mode A page (/polling): the ticket panel fed by periodic GET /tickets?since=cursor.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo } from 'react';
import { Dashboard } from '../components/Dashboard';
import { createApi } from '../lib/api';
import { config } from '../lib/config';
import { useRequestCounter } from '../lib/requestCounter';
import { useTicketsPolling } from '../lib/useTicketsPolling';

export function PollingPage() {
  const counter = useRequestCounter();
  const api = useMemo(
    () => createApi({ baseUrl: config.apiBaseUrl, onRequest: counter.increment }),
    [counter],
  );
  const feed = useTicketsPolling({
    api,
    intervalMs: config.pollingIntervalMs,
    snapshotLimit: config.snapshotLimit,
  });
  return (
    <Dashboard
      mode="polling"
      intervalMs={config.pollingIntervalMs}
      feed={feed}
      api={api}
      counter={counter}
      description="O navegador pergunta ao servidor por mudanças em intervalo fixo, mesmo quando não há nenhuma. Observe o contador de requisições subir sozinho."
    />
  );
}
