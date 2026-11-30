/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        MetricRow.tsx
 * @description Metric rows: a description list of label and value pairs (request breakdown, resource details).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import styles from './MetricRow.module.css';

export function MetricList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <dl className={styles['list']} {...(label === undefined ? {} : { 'aria-label': label })}>
      {children}
    </dl>
  );
}

export interface MetricRowProps {
  label: string;
  value: ReactNode;
  mono?: boolean;
  /** data-testid of the value element. */
  testId?: string;
  /** Explanation shown as the native tooltip of the row. */
  title?: string;
}

export function MetricRow({ label, value, mono = true, testId, title }: MetricRowProps) {
  return (
    <div className={styles['row']} {...(title === undefined ? {} : { title })}>
      <dt className={styles['label']}>{label}</dt>
      <dd
        className={styles['value']}
        data-mono={mono ? 'true' : undefined}
        {...(testId === undefined ? {} : { 'data-testid': testId })}
      >
        {value}
      </dd>
    </div>
  );
}
