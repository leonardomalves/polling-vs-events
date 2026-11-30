/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ConnectionStatus.tsx
 * @description Shows the connection state of the active hook as text plus a colour dot (never colour alone).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ClientState } from '../lib/clientState';

const LABELS: Record<ClientState, string> = {
  loading_snapshot: 'Carregando snapshot',
  connecting: 'Conectando ao stream',
  open: 'Conectado',
  reconnecting: 'Reconectando',
  retry_wait: 'Aguardando nova tentativa',
  polling: 'Consultando periodicamente',
};

const TONES: Record<ClientState, 'ok' | 'wait' | 'bad'> = {
  loading_snapshot: 'wait',
  connecting: 'wait',
  open: 'ok',
  reconnecting: 'wait',
  retry_wait: 'bad',
  polling: 'ok',
};

export interface ConnectionStatusProps {
  state: ClientState;
  error?: string | null;
}

export function ConnectionStatus({ state, error = null }: ConnectionStatusProps) {
  return (
    <p className="status" data-testid="connection-status" data-state={state} role="status">
      <span className={`dot dot-${TONES[state]}`} aria-hidden="true" />
      <span>{LABELS[state]}</span>
      {error === null ? null : (
        <span className="status-error" data-testid="connection-error">
          {' '}
          ({error})
        </span>
      )}
    </p>
  );
}
