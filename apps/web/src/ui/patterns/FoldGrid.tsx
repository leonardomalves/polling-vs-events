/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        FoldGrid.tsx
 * @description Fold grid: a layout that fills exactly one screen from 1280x760 and flows normally below, keeping WCAG reflow.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import styles from './FoldGrid.module.css';

export interface FoldGridProps {
  columns?: 1 | 2 | 3 | 4;
  /** Row template: only the "fill" row takes the remaining height. */
  rows?: 'auto' | 'fill' | 'head-fill' | 'head-strip-fill';
  children: ReactNode;
  testId?: string;
}

export function FoldGrid({ columns = 1, rows = 'auto', children, testId }: FoldGridProps) {
  return (
    <div
      className={styles['grid']}
      data-columns={columns}
      data-rows={rows}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      {children}
    </div>
  );
}

export interface FoldCellProps {
  /** Columns spanned (4 means the full width). */
  span?: 1 | 2 | 3 | 4;
  /** True when the content has an inner region that scrolls (a table): the cell becomes a flex column. */
  scroll?: boolean;
  children: ReactNode;
}

export function FoldCell({ span = 1, scroll = false, children }: FoldCellProps) {
  return (
    <div className={styles['cell']} data-span={span} data-scroll={scroll ? 'true' : undefined}>
      {children}
    </div>
  );
}
