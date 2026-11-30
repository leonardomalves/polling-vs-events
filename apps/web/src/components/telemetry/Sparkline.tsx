/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Sparkline.tsx
 * @description Decorative mini line chart (no axes) for stat tiles; breaks at missing values and never draws zeros for them.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { linePath, linearScale, type XY } from '../../domain/chartMath';

export interface SparklineProps {
  values: readonly (number | null)[];
  /** Color slot 1..3 (default 1). */
  slot?: 1 | 2 | 3;
  testId?: string;
}

const W = 100;
const H = 28;

export function Sparkline({ values, slot = 1, testId }: SparklineProps) {
  const usable = values.filter((v): v is number => v !== null);
  if (usable.length < 2) {
    return <div className="spark spark-empty" aria-hidden="true" data-testid={testId} />;
  }
  const lo = Math.min(...usable, 0);
  const hi = Math.max(...usable);
  const y = linearScale(lo, hi === lo ? lo + 1 : hi, H - 3, 3);
  const x = linearScale(0, values.length - 1, 1, W - 1);
  const points: XY[] = values.map((v, i) => ({ x: x(i), y: v === null ? null : y(v) }));
  const d = linePath(points);
  return (
    <svg
      className="spark"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      data-testid={testId}
    >
      <path className={`spark-line series-${slot}`} d={d} fill="none" />
    </svg>
  );
}
