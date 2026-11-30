/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        StatusIcon.tsx
 * @description State icon: check (ok), triangle (attention), octagon (critical), dashed ring (unknown); the shape differs so state never relies on color alone.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import styles from './StatusIcon.module.css';
import type { Level } from './types';

export interface StatusIconProps {
  level: Level;
  size?: number;
}

export function StatusIcon({ level, size = 16 }: StatusIconProps) {
  return (
    <svg
      className={styles['icon']}
      data-level={level}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      {level === 'ok' ? (
        <>
          <circle cx="8" cy="8" r="7" className={styles['fill']} />
          <path d="M4.5 8.3l2.4 2.4 4.6-5" className={styles['mark']} />
        </>
      ) : level === 'attention' ? (
        <>
          <path d="M8 1.5l7 12.5H1z" className={styles['fill']} />
          <path d="M8 6v3.6M8 11.6v.9" className={styles['mark']} />
        </>
      ) : level === 'critical' ? (
        <>
          <path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z" className={styles['fill']} />
          <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" className={styles['mark']} />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="7" className={styles['ring']} />
          <path d="M5 8h6" className={styles['markMuted']} />
        </>
      )}
    </svg>
  );
}
