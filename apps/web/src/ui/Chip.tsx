/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Chip.tsx
 * @description State chip: shape icon plus text for attention and critical (never color alone).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ComponentPropsWithoutRef } from 'react';
import styles from './Chip.module.css';
import { cx } from './cx';
import { StatusIcon } from './StatusIcon';
import type { Level } from './types';

export interface ChipProps extends ComponentPropsWithoutRef<'span'> {
  level: Level;
}

export function Chip({ level, className, children, ...rest }: ChipProps) {
  return (
    <span {...rest} className={cx(styles['chip'], className)} data-level={level}>
      <StatusIcon level={level} size={12} />
      <span>{children}</span>
    </span>
  );
}
