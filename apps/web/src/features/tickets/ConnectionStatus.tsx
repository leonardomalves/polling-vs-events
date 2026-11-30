/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ConnectionStatus.tsx
 * @description Shows the connection state of the active hook as text plus a shape icon (never color alone).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ClientState } from '../../lib/clientState';
import { StatusIcon } from '../../ui';
import styles from './ConnectionStatus.module.css';
import { CONNECTION_LABELS, CONNECTION_TONES } from './ticketsView';

export interface ConnectionStatusProps {
  state: ClientState;
  error?: string | null;
}

export function ConnectionStatus({ state, error = null }: ConnectionStatusProps) {
  return (
    <p
      className={styles['status']}
      data-testid="connection-status"
      data-state={state}
      role="status"
    >
      <StatusIcon level={CONNECTION_TONES[state]} size={14} />
      <span>{CONNECTION_LABELS[state]}</span>
      {error === null ? null : (
        <span className={styles['error']} data-testid="connection-error">
          ({error})
        </span>
      )}
    </p>
  );
}
