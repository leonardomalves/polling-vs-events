/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        KpiStrip.tsx
 * @description KPI strip: compact KPI cells in one framed row separated by dividers.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import styles from './KpiStrip.module.css';

export interface KpiStripProps {
  /** Accessible name of the group of indicators. */
  label: string;
  children: ReactNode;
  /** Number of cells; with `wideFirst` it picks the column template. */
  count?: 3 | 4 | 5 | 7;
  /** The first cell (the highlighted one) gets about 1.5 times the width of the others. */
  wideFirst?: boolean;
  testId?: string;
}

export function KpiStrip({ label, children, count, wideFirst = false, testId }: KpiStripProps) {
  return (
    <div
      className={styles['strip']}
      role="group"
      aria-label={label}
      data-wide-first={wideFirst && count !== undefined ? 'true' : undefined}
      data-count={count}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      {children}
    </div>
  );
}
