/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Gauge.tsx
 * @description Horizontal meter (role="meter") for capacity ratios, with a marker at the attention limit.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { Level } from '../domain/thresholds';
import styles from './Gauge.module.css';

export interface GaugeProps {
  /** 0 to 100, or null for "sem dados" (the fill is then hidden, never drawn as empty-as-zero). */
  percent: number | null;
  level: Level;
  /** Position (0 to 100) of the attention limit marker. */
  limit?: number;
  label: string;
  /** Readable value for assistive technology, e.g. "1 de 10.000 conexões". */
  valueText: string;
  testId?: string;
}

export function Gauge({ percent, level, limit, label, valueText, testId }: GaugeProps) {
  const clamped = percent === null ? null : Math.max(0, Math.min(100, percent));
  return (
    <div
      className={styles['gauge']}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(clamped === null ? {} : { 'aria-valuenow': clamped })}
      aria-valuetext={clamped === null ? 'sem dados' : valueText}
      data-testid={testId}
    >
      <svg width="100%" height="6" aria-hidden="true" focusable="false">
        <rect className={styles['track']} x="0" y="1" width="100%" height="4" rx="2" />
        {clamped === null ? null : (
          <rect
            className={styles['fill']}
            data-level={level}
            x="0"
            y="1"
            width={`${Math.max(clamped, 1.5)}%`}
            height="4"
            rx="2"
          />
        )}
        {limit === undefined ? null : (
          <rect className={styles['limit']} x={`${limit}%`} y="0" width="2" height="6" />
        )}
      </svg>
    </div>
  );
}
