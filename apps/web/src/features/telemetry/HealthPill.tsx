/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        HealthPill.tsx
 * @description Overall health as a pill in the page header (Operacional, Degradado, Sem dados) and the attention strip that lists the reasons in a band whose height is always reserved.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { HealthSummary, Level } from '../../domain/thresholds';
import { StatusIcon } from '../../ui';
import styles from './HealthPill.module.css';

const LEVEL_OF: Record<HealthSummary['health'], Level> = {
  ok: 'ok',
  degraded: 'attention',
  'no-data': 'unknown',
};

export function HealthPill({ summary }: { summary: HealthSummary }) {
  const level = LEVEL_OF[summary.health];
  return (
    <>
      <p
        className={styles['pill']}
        data-testid="health-banner"
        data-state={summary.health}
        data-level={level}
      >
        <StatusIcon level={level} size={14} />
        <span className={styles['caption']}>Saúde</span>
        <span data-testid="health-label">{summary.label}</span>
      </p>
      {/* announced only when the state changes: the text depends on the state alone, not on each tick */}
      <p className="sr-only" role="status" aria-live="polite" data-testid="health-live">
        {`Saúde geral da API: ${summary.label}`}
      </p>
    </>
  );
}

export interface AttentionStripProps {
  summary: HealthSummary;
  paused: boolean;
  /** Information that is not an alert (the API restarted). */
  notices: readonly string[];
}

/**
 * The 32 px band under the header. It only has content when something needs attention, but it is always
 * there, so the page below never moves when a reason appears or goes away.
 */
export function AttentionStrip({ summary, paused, notices }: AttentionStripProps) {
  const reasons =
    summary.health === 'degraded' || summary.health === 'no-data' ? summary.reasons : [];
  const lines = [
    ...reasons,
    ...notices,
    ...(paused ? ['Coleta pausada: os valores não são atualizados.'] : []),
  ];
  const active = lines.length > 0;
  const level: Level = summary.health === 'degraded' ? 'attention' : 'unknown';
  return (
    <div
      className={styles['strip']}
      data-active={active ? 'true' : 'false'}
      data-level={active ? level : undefined}
      data-testid="attention-strip"
    >
      {active ? (
        <>
          <StatusIcon level={level} size={16} />
          <ul className={styles['reasons']} data-testid="health-reasons" title={lines.join(' ')}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
