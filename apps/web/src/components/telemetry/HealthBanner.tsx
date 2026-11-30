/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        HealthBanner.tsx
 * @description Overall health strip (Operacional / Degradado / Sem dados) with a polite live region that only reports state changes.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { HealthSummary, Level } from '../../domain/thresholds';
import { StatusIcon } from './StatusIcon';

const LEVEL_OF: Record<HealthSummary['health'], Level> = {
  ok: 'ok',
  degraded: 'attention',
  'no-data': 'unknown',
};

export function HealthBanner({ summary, paused }: { summary: HealthSummary; paused: boolean }) {
  const level = LEVEL_OF[summary.health];
  return (
    <section
      className={`health level-${level}`}
      aria-labelledby="health-title"
      data-testid="health-banner"
      data-state={summary.health}
    >
      <StatusIcon level={level} />
      <div className="health-body">
        <h2 id="health-title">
          Saúde geral: <span data-testid="health-label">{summary.label}</span>
        </h2>
        {summary.reasons.length > 0 ? (
          <ul className="health-reasons" data-testid="health-reasons">
            {summary.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        ) : (
          <p className="health-reasons">Todos os indicadores dentro dos limites.</p>
        )}
        {paused ? (
          <p className="health-reasons">Coleta pausada: os valores não são atualizados.</p>
        ) : null}
      </div>
      {/* announced only when the state changes: the text depends on the state alone, not on each tick */}
      <p className="sr-only" role="status" aria-live="polite" data-testid="health-live">
        {`Saúde geral da API: ${summary.label}`}
      </p>
    </section>
  );
}
