/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Tabs.tsx
 * @description Tabs with the full ARIA pattern: tablist, tab, tabpanel, roving tabindex, arrows, Home and End; hidden panels are not focusable.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Tabs.module.css';

export interface TabItem {
  id: string;
  label: string;
  panel: ReactNode;
  testId?: string;
}

export interface TabsProps {
  /** Accessible name of the tab list. */
  label: string;
  items: readonly TabItem[];
  /** Controlled selection. */
  value?: string;
  defaultValue?: string;
  onChange?(id: string): void;
}

export function Tabs({ label, items, value, defaultValue, onChange }: TabsProps) {
  const base = useId();
  const [inner, setInner] = useState(defaultValue ?? items[0]?.id ?? '');
  const selected = value ?? inner;
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  const select = (id: string, focus: boolean): void => {
    setInner(id);
    onChange?.(id);
    if (focus) buttons.current.get(id)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = items.findIndex((item) => item.id === selected);
    if (index < 0 || items.length === 0) return;
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    const target = items[next];
    if (target !== undefined) select(target.id, true);
  };

  return (
    <div className={styles['tabs']}>
      <div className={styles['list']} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {items.map((item) => {
          const active = item.id === selected;
          return (
            <button
              key={item.id}
              ref={(el) => {
                if (el === null) buttons.current.delete(item.id);
                else buttons.current.set(item.id, el);
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${item.id}`}
              className={styles['tab']}
              aria-selected={active}
              aria-controls={`${base}-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => select(item.id, false)}
              {...(item.testId === undefined ? {} : { 'data-testid': item.testId })}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item) => {
        const active = item.id === selected;
        return (
          <div
            key={item.id}
            role="tabpanel"
            id={`${base}-panel-${item.id}`}
            aria-labelledby={`${base}-tab-${item.id}`}
            className={styles['panel']}
            hidden={!active}
            {...(item.testId === undefined ? {} : { 'data-testid': `${item.testId}-panel` })}
          >
            {active ? item.panel : null}
          </div>
        );
      })}
    </div>
  );
}
