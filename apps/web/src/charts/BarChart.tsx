/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        BarChart.tsx
 * @description Distribution chart: one labeled horizontal bar per histogram bucket (count and share are written on every row).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { BucketCount } from '../domain/histogram';
import styles from './BarChart.module.css';
import { formatSeconds } from '../domain/format';

export interface BarChartProps {
  id: string;
  buckets: readonly BucketCount[];
}

export function bucketLabel(b: BucketCount): string {
  if (b.upper === Number.POSITIVE_INFINITY) return `> ${formatSeconds(b.lower).text}`;
  if (b.lower === 0) return `≤ ${formatSeconds(b.upper).text}`;
  return `${formatSeconds(b.lower).value}–${formatSeconds(b.upper).text}`;
}

function share(count: number, total: number): string {
  const pct = (count / total) * 100;
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: pct < 10 ? 1 : 0 }).format(pct)} %`;
}

export function BarChart({ id, buckets }: BarChartProps) {
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  if (total <= 0) {
    return (
      <p className={styles['empty']} data-testid={`chart-${id}-empty`}>
        Sem requisições medidas no período.
      </p>
    );
  }
  const max = Math.max(...buckets.map((b) => b.count));
  return (
    <ol className={styles['bars']} data-testid={`chart-${id}-plot`}>
      {buckets.map((b) => (
        <li key={b.upper} className={styles['row']} data-testid={`chart-${id}-bar`}>
          <span className={styles['label']}>{bucketLabel(b)}</span>
          <svg
            className={styles['svg']}
            width="100%"
            height="14"
            aria-hidden="true"
            focusable="false"
          >
            <rect className={styles['track']} x="0" y="3" width="100%" height="8" rx="4" />
            {b.count > 0 ? (
              <rect
                className={styles['fill']}
                x="0"
                y="3"
                width={`${Math.max((b.count / max) * 100, 1.5)}%`}
                height="8"
                rx="4"
              />
            ) : null}
          </svg>
          <span className={styles['value']}>
            {new Intl.NumberFormat('pt-BR').format(b.count)}{' '}
            <span className={styles['share']}>({share(b.count, total)})</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
