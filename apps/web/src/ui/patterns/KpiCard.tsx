/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        KpiCard.tsx
 * @description KPI card: label, icon capsule, value and unit, one-line footer, optional sparkline or meter; state chip only for attention and critical.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ArrowDown, ArrowRight, ArrowUp, Info } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Chip } from '../Chip';
import { Icon } from '../Icon';
import type { Entity, IconComponent, Level } from '../types';
import styles from './KpiCard.module.css';

/** `cell` is a 88 px cell without its own border, made to sit inside a KpiStrip. */
export type KpiVariant = 'compact' | 'default' | 'hero' | 'cell';

export interface KpiTrend {
  direction: 'up' | 'down' | 'flat';
  text: string;
}

export interface KpiCardProps {
  /** Suffix of the data-testid ("stat-<id>") and base of the element ids. */
  id: string;
  label: string;
  /** Formatted number (or text); ignored when noData is true. */
  value: string;
  unit?: string;
  /** No reading yet: shows an em dash, the "waiting" footer and keeps the same height. */
  noData?: boolean;
  /** Only attention and critical show a chip; ok is silent, unknown is the no-data state. */
  level?: Level;
  variant?: KpiVariant;
  icon?: IconComponent;
  entity?: Entity;
  /** One short line (delta, context). Long sentences belong in help. */
  context?: ReactNode;
  /** The reading is older than the freshness limit: dimmed, and the last value is not shown as current. */
  stale?: boolean;
  /** Highlights the card (tinted by its entity color); one per strip at most. */
  emphasis?: boolean;
  trend?: KpiTrend | null;
  /** Long explanation, shown as a tooltip and read through aria-describedby. */
  help?: string;
  /** Sparkline slot (24 px high); hidden when a meter is given. */
  spark?: ReactNode;
  /** Meter slot (4 px bar) for percentages. */
  meter?: ReactNode;
  waitingText?: string;
}

const CHIP_TEXT = { attention: 'Atenção', critical: 'Crítico' } as const;
const TREND_ICON = { up: ArrowUp, down: ArrowDown, flat: ArrowRight } as const;

export function KpiCard({
  id,
  label,
  value,
  unit,
  noData = false,
  level = 'ok',
  variant = 'default',
  icon,
  entity,
  context,
  stale = false,
  emphasis = false,
  trend = null,
  help,
  spark,
  meter,
  waitingText = 'aguardando a 1ª coleta',
}: KpiCardProps) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const helpId = `${uid}-help`;
  const alert = level === 'attention' || level === 'critical' ? level : null;
  const showCapsule = icon !== undefined && variant !== 'compact';
  const empty = noData || stale;
  const footText = stale ? 'desatualizado' : noData ? waitingText : context;
  const [dismissed, setDismissed] = useState(false);
  const onTipKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'Escape') setDismissed(true);
  };

  return (
    <article
      className={styles['card']}
      data-testid={`stat-${id}`}
      data-variant={variant}
      data-level={empty ? 'unknown' : level}
      data-stale={stale ? 'true' : undefined}
      data-long={
        !empty && (value.length >= 7 || value.length + (unit?.length ?? 0) > 15)
          ? 'true'
          : undefined
      }
      data-emphasis={emphasis ? 'true' : undefined}
      data-tip-dismissed={dismissed ? 'true' : undefined}
      onMouseLeave={() => setDismissed(false)}
      {...(entity === undefined ? {} : { 'data-entity': entity })}
      aria-labelledby={labelId}
      {...(help === undefined ? {} : { 'aria-describedby': helpId })}
    >
      <div className={styles['head']}>
        <h3 id={labelId} className={styles['label']} title={label}>
          {label}
        </h3>
        {alert === null || empty ? null : (
          <Chip level={alert} role="status" data-testid={`stat-${id}-level`}>
            {CHIP_TEXT[alert]}
          </Chip>
        )}
        {help === undefined ? null : (
          <button
            type="button"
            className={styles['info']}
            aria-label={`Mais informações: ${label}`}
            aria-describedby={helpId}
            onKeyDown={onTipKey}
            onBlur={() => setDismissed(false)}
            data-testid={`stat-${id}-info`}
          >
            <Info size={13} strokeWidth={1.75} aria-hidden="true" focusable="false" />
          </button>
        )}
      </div>
      {showCapsule ? (
        <span className={styles['capsule']} aria-hidden="true">
          <Icon icon={icon} />
        </span>
      ) : null}
      <p
        className={empty ? `${styles['value']} ${styles['empty']}` : styles['value']}
        data-testid={`stat-${id}-value`}
      >
        {empty ? (
          // the dash is generated content (see the CSS), so assistive technology reads only "sem dados"
          <span className={styles['number']} data-empty="true">
            <span className="sr-only">{stale ? 'desatualizado' : 'sem dados'}</span>
          </span>
        ) : (
          <>
            <span className={styles['number']}>{value}</span>
            {unit === undefined || unit === '' ? null : (
              <span className={styles['unit']}> {unit}</span>
            )}
          </>
        )}
      </p>
      <div className={styles['foot']}>
        {trend === null || empty ? null : (
          <span className={styles['trend']} data-testid={`stat-${id}-trend`}>
            <Icon icon={TREND_ICON[trend.direction]} size={12} />
            <span>{trend.text}</span>
          </span>
        )}
        {footText === undefined ? null : <span className={styles['text']}>{footText}</span>}
        {empty ? (
          <span className={styles['spark']} data-testid={`stat-${id}-spark`} aria-hidden="true">
            <svg width="100%" height="24" focusable="false">
              <line
                x1="0"
                x2="100%"
                y1="12"
                y2="12"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                opacity="0.5"
              />
            </svg>
          </span>
        ) : meter === undefined && spark !== undefined ? (
          <span className={styles['spark']} data-testid={`stat-${id}-spark`}>
            {spark}
          </span>
        ) : null}
      </div>
      {meter !== undefined && !empty ? <div className={styles['meter']}>{meter}</div> : null}
      {help === undefined ? null : (
        <span id={helpId} role="tooltip" className={styles['tooltip']}>
          {help}
        </span>
      )}
    </article>
  );
}
