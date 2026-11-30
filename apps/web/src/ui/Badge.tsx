/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Badge.tsx
 * @description Badge: neutral label or entity tag (events blue, polling orange) with a leading dot; text stays in the ink color.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ComponentPropsWithoutRef } from 'react';
import styles from './Badge.module.css';
import { cx } from './cx';
import type { Entity } from './types';

export interface BadgeProps extends ComponentPropsWithoutRef<'span'> {
  entity?: Entity;
  mono?: boolean;
}

export function Badge({ entity, mono = false, className, children, ...rest }: BadgeProps) {
  return (
    <span
      {...rest}
      className={cx(styles['badge'], className)}
      data-mono={mono ? 'true' : undefined}
      {...(entity === undefined ? {} : { 'data-entity': entity })}
    >
      {entity === undefined ? null : <span className={styles['dot']} aria-hidden="true" />}
      {children}
    </span>
  );
}
