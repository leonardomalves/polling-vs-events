/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        SegmentedControl.tsx
 * @description Segmented control: one pressed option in a group (buttons with aria-pressed), used for time window and axis.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import styles from './SegmentedControl.module.css';

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
  testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  /** Visible caption before the options (optional). */
  caption?: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange(id: T): void;
}

export function SegmentedControl<T extends string>({
  label,
  caption,
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div className={styles['group']} role="group" aria-label={label}>
      {caption === undefined ? null : (
        <span className={styles['caption']} aria-hidden="true">
          {caption}
        </span>
      )}
      <div className={styles['track']}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={styles['segment']}
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            {...(option.testId === undefined ? {} : { 'data-testid': option.testId })}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
