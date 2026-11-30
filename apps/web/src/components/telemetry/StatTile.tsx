/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        StatTile.tsx
 * @description Scoreboard tile: large value with unit, state chip (icon + text), trend, optional gauge and sparkline.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import type { Formatted } from '../../domain/format';
import { formatTrend } from '../../domain/format';
import { LEVEL_LABEL, type Level } from '../../domain/thresholds';
import type { TrendInfo } from '../../domain/telemetry';
import { Sparkline } from './Sparkline';
import { StatusIcon, TrendIcon } from './StatusIcon';

export interface StatTileProps {
  id: string;
  label: string;
  formatted: Formatted;
  level: Level;
  trend?: TrendInfo | null;
  spark?: readonly (number | null)[];
  sparkSlot?: 1 | 2 | 3;
  /** Secondary line, e.g. "de 10.000 conexões" or the limit that applies. */
  detail?: string;
  /** False for tiles without a limit (the state chip would imply a judgement). */
  showLevel?: boolean;
  children?: ReactNode;
}

export function StatTile({
  id,
  label,
  formatted,
  level,
  trend,
  spark,
  sparkSlot,
  detail,
  showLevel = true,
  children,
}: StatTileProps) {
  const noData = formatted.unit === '' && formatted.value === 'sem dados';
  return (
    <article
      className="stat"
      data-testid={`stat-${id}`}
      data-level={level}
      aria-labelledby={`stat-${id}-label`}
    >
      <header className="stat-head">
        <h3 id={`stat-${id}-label`} className="stat-label">
          {label}
        </h3>
        {showLevel ? (
          <span className={`chip level-${level}`} data-testid={`stat-${id}-level`}>
            <StatusIcon level={level} />
            <span>{LEVEL_LABEL[level]}</span>
          </span>
        ) : null}
      </header>
      <p
        className={noData ? 'stat-value stat-nodata' : 'stat-value'}
        data-testid={`stat-${id}-value`}
      >
        <span className="stat-number">{formatted.value}</span>
        {formatted.unit === '' ? null : <span className="stat-unit"> {formatted.unit}</span>}
      </p>
      {trend === undefined || trend === null ? null : (
        <p className="stat-trend" data-testid={`stat-${id}-trend`}>
          <TrendIcon direction={trend.direction} />
          <span>{formatTrend(trend.direction, trend.changePct)}</span>
        </p>
      )}
      {detail === undefined ? null : <p className="stat-detail">{detail}</p>}
      {children}
      {spark === undefined ? null : <Sparkline values={spark} slot={sparkSlot ?? 1} />}
    </article>
  );
}
