/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        FlowStrip.tsx
 * @description Event flow strip: POST to Postgres, Redis PUBLISH, gateway subscription and SSE frames, connected by arrows, each step with its rate.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ArrowRight } from 'lucide-react';
import { Fragment } from 'react';
import { Icon } from '../../ui';
import styles from './FlowStrip.module.css';
import type { FlowStep } from './telemetryView';

export function FlowStrip({ steps, stale }: { steps: readonly FlowStep[]; stale: boolean }) {
  return (
    <section
      className={styles['flow']}
      aria-label="Fluxo de um evento, do POST ao frame SSE"
      data-testid="event-flow"
      data-stale={stale ? 'true' : undefined}
    >
      <p className={styles['title']}>Fluxo do evento</p>
      <ol className={styles['steps']}>
        {steps.map((step, index) => (
          <Fragment key={step.id}>
            {index === 0 ? null : (
              <li className={styles['arrow']} aria-hidden="true">
                <Icon icon={ArrowRight} size={16} />
              </li>
            )}
            <li className={styles['step']} data-testid={`flow-${step.id}`}>
              <span className={styles['label']}>{step.label}</span>
              <span className={styles['reading']}>
                {stale ? (
                  <span className={styles['stale']}>desatualizado</span>
                ) : (
                  <>
                    <span className={styles['value']} data-testid={`flow-${step.id}-value`}>
                      {step.value}
                    </span>
                    {step.unit === '' ? null : <span className={styles['unit']}>{step.unit}</span>}
                    {step.note === undefined ? null : (
                      <span className={styles['note']}>· {step.note}</span>
                    )}
                  </>
                )}
              </span>
            </li>
          </Fragment>
        ))}
      </ol>
    </section>
  );
}
