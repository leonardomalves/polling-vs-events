/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        HowItWorks.tsx
 * @description Short three-step explanation of the delivery mechanism of a mode, shown beside the ticket table.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { MODE_COPY, type Mode } from './ticketsView';
import styles from './HowItWorks.module.css';

export function HowItWorks({ mode }: { mode: Mode }) {
  const copy = MODE_COPY[mode];
  return (
    <section
      className={styles['card']}
      aria-labelledby={`how-${mode}-title`}
      data-testid="how-it-works"
      data-entity={mode}
    >
      <h2 id={`how-${mode}-title`} className={styles['title']}>
        Como funciona
      </h2>
      <ol className={styles['steps']}>
        {copy.steps.map((step, index) => (
          <li key={step} className={styles['step']}>
            <span className={styles['number']} aria-hidden="true">
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
