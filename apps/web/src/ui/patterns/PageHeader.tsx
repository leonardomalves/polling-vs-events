/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        PageHeader.tsx
 * @description Page header: optional eyebrow, 16 px title, short muted description and actions on the right, in one line.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import type { Entity } from '../types';
import styles from './PageHeader.module.css';

export interface PageHeaderProps {
  title: string;
  eyebrow?: string;
  /** Fixed entity color: a dot of that color comes before the title. */
  entity?: Entity;
  /** One short sentence; the full text is also the native tooltip. */
  description?: string;
  actions?: ReactNode;
  testId?: string;
}

export function PageHeader({
  title,
  eyebrow,
  entity,
  description,
  actions,
  testId,
}: PageHeaderProps) {
  return (
    <header
      className={styles['header']}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      <div className={styles['heading']}>
        {eyebrow === undefined ? null : <p className={styles['eyebrow']}>{eyebrow}</p>}
        <h1
          className={styles['title']}
          {...(entity === undefined ? {} : { 'data-entity': entity })}
        >
          {entity === undefined ? null : <span className={styles['dot']} aria-hidden="true" />}
          {title}
        </h1>
      </div>
      {description === undefined ? null : (
        <p className={styles['description']} title={description}>
          {description}
        </p>
      )}
      {actions === undefined ? null : <div className={styles['actions']}>{actions}</div>}
    </header>
  );
}
