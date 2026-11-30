/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        RequestCounter.tsx
 * @description Requests of this panel by kind (snapshot, since, resync, stream, write) as a ranked bar list, plus the /metrics scrapes kept apart from the comparison.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useRequestCounts, type RequestCounter as Counter } from '../../lib/requestCounter';
import type { Entity } from '../../ui';
import styles from './RequestCounter.module.css';

export interface RequestCounterProps {
  counter: Counter;
  /** Color of the bars: the entity of the panel. */
  entity?: Entity;
}

const ROWS = [
  { key: 'snapshot', label: 'snapshot', hint: 'GET /tickets (carga inicial)' },
  { key: 'poll', label: 'polling (since)', hint: 'GET /tickets?since' },
  { key: 'resync', label: 'resync', hint: 'GET /tickets?since após reset' },
  { key: 'stream', label: 'stream (SSE)', hint: 'GET /stream (abertura da conexão)' },
  { key: 'write', label: 'escritas (POST)', hint: 'POST /tickets' },
] as const;

export function RequestCounter({ counter, entity }: RequestCounterProps) {
  const counts = useRequestCounts(counter);
  const max = Math.max(1, ...ROWS.map((row) => counts[row.key]));
  return (
    <section
      className={styles['card']}
      aria-labelledby="request-counter-title"
      data-testid="request-counter"
      {...(entity === undefined ? {} : { 'data-entity': entity })}
    >
      <header className={styles['head']}>
        <h2 id="request-counter-title" className={styles['title']}>
          Requisições por tipo
        </h2>
        <p className={styles['total']}>
          <span className={styles['totalLabel']}>total</span>{' '}
          <output data-testid="request-count-total" aria-live="off">
            {counts.total}
          </output>
        </p>
      </header>
      <ul className={styles['list']}>
        {ROWS.map((row) => (
          <li key={row.key} className={styles['row']} title={row.hint}>
            <span className={styles['label']}>{row.label}</span>
            <svg
              className={styles['bar']}
              width="100%"
              height="8"
              aria-hidden="true"
              focusable="false"
            >
              <rect className={styles['track']} x="0" y="0" width="100%" height="8" rx="4" />
              {counts[row.key] > 0 ? (
                <rect
                  className={styles['fill']}
                  x="0"
                  y="0"
                  width={`${Math.max((counts[row.key] / max) * 100, 2)}%`}
                  height="8"
                  rx="4"
                />
              ) : null}
            </svg>
            <output
              className={styles['value']}
              aria-live="off"
              data-testid={`request-count-${row.key}`}
            >
              {counts[row.key]}
            </output>
          </li>
        ))}
      </ul>
      {counts.metrics > 0 ? (
        <p className={styles['aside']} data-testid="request-count-metrics">
          Coletas de /metrics: {counts.metrics} (fora da comparação)
        </p>
      ) : null}
    </section>
  );
}
