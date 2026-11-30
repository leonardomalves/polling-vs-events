/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ActivityIndicator.tsx
 * @description Compact activity indicator for the 48 px shell header: an icon, a label, short details and an optional action button; it receives everything by props and has no live region.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Button } from '../Button';
import { Icon } from '../Icon';
import type { DataAttributes, IconComponent } from '../types';
import styles from './ActivityIndicator.module.css';

export interface ActivityDetail {
  text: string;
  /** Kept on narrow windows; the others are dropped there (the whole text stays in the title). */
  essential?: boolean;
}

export interface ActivityIndicatorProps extends DataAttributes {
  icon: IconComponent;
  /** Accessible name of the group, also the first words of the visible text. */
  label: string;
  details: readonly ActivityDetail[];
  /** `busy` is a run in progress (animated mark); `done` is the short stay of a finished one. */
  state: 'busy' | 'done';
  action?: { label: string; icon: IconComponent; onClick(): void; testId?: string };
  testId?: string;
}

export function ActivityIndicator({
  icon,
  label,
  details,
  state,
  action,
  testId,
  ...rest
}: ActivityIndicatorProps) {
  const full = [label, ...details.map((d) => d.text)].join(' · ');
  return (
    <div
      {...rest}
      role="group"
      aria-label={label}
      className={styles['indicator']}
      data-state={state}
      title={full}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      <span className={styles['mark']} aria-hidden="true">
        <Icon icon={icon} size={14} />
      </span>
      <span
        className={styles['text']}
        {...(testId === undefined ? {} : { 'data-testid': `${testId}-text` })}
      >
        <span className={styles['label']}>{label}</span>
        {details.map((d) => (
          <span
            key={d.text}
            className={styles['detail']}
            data-essential={d.essential === true ? 'true' : undefined}
          >
            {' · '}
            {d.text}
          </span>
        ))}
      </span>
      {action === undefined ? null : (
        <Button
          size="sm"
          icon={action.icon}
          onClick={action.onClick}
          {...(action.testId === undefined ? {} : { 'data-testid': action.testId })}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
