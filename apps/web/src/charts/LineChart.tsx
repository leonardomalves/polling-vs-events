/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        LineChart.tsx
 * @description Own SVG time-series chart: nice Y scale, gap-aware lines and areas, threshold lines, hover and keyboard crosshair tooltip.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  areaPath,
  bandPath,
  linePath,
  stackSeries,
  linearScale,
  nearestIndex,
  timeTicks,
  type XY,
} from '../domain/chartMath';
import {
  formatClock,
  formatRelative,
  formatAxisTicks,
  niceAxis,
  formatValue,
  noData,
  type UnitKind,
} from '../domain/format';
import { useElementSize } from '../ui/hooks/useElementSize';
import styles from './LineChart.module.css';

export interface ChartSeries {
  id: string;
  label: string;
  /** Categorical color slot (fixed order, see styles: --series-1..3). */
  slot: 1 | 2 | 3 | 4;
  values: readonly (number | null)[];
  area?: boolean;
}

/** A reading that only shows in the tooltip (for example the p50 beside two p95 lines). */
export interface TooltipExtra {
  id: string;
  label: string;
  values: readonly (number | null)[];
  unit: UnitKind;
}

export interface ThresholdLine {
  value: number;
  label: string;
}

export interface LineChartProps {
  id: string;
  times: readonly number[];
  series: readonly ChartSeries[];
  hidden: ReadonlySet<string>;
  unit: UnitKind;
  yMin?: number | 'auto';
  yMax?: number;
  thresholds?: readonly ThresholdLine[];
  /** Series drawn as stacked areas (the axis starts at zero); the tooltip still shows each own value. */
  stacked?: boolean;
  tooltipExtras?: readonly TooltipExtra[];
  /** A time gap above this breaks the line (paused or failed collections). */
  gapMs: number;
  rangeMs: number;
  timeAxis: 'relative' | 'absolute';
  /** One-sentence description for assistive technology. */
  summary: string;
}

const M = { top: 12, right: 14, bottom: 28, left: 62 } as const;
const MIN_SPAN_MS = 20_000;
const CHAR_PX = 6.6;

export function LineChart(props: LineChartProps) {
  const {
    id,
    times,
    series,
    hidden,
    unit,
    thresholds = [],
    stacked = false,
    tooltipExtras = [],
    gapMs,
    rangeMs,
    timeAxis,
  } = props;
  const [ref, { width, height }] = useElementSize<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const visible = series.filter((s) => !hidden.has(s.id));
  const plotW = Math.max(40, width - M.left - M.right);
  const plotH = Math.max(40, height - M.top - M.bottom);
  const last = times[times.length - 1];
  const first = times[0];

  // Y domain from what is visible (plus the limit lines, so they always fit on the axis)
  const stack = stacked ? stackSeries(visible.map((s) => s.values)) : null;
  const values: number[] = [];
  if (stack === null) {
    for (const s of visible) for (const v of s.values) if (v !== null) values.push(v);
  } else {
    for (const top of stack.slice(-1)) for (const v of top) if (v !== null) values.push(v);
  }
  const hasData = values.length > 0 && last !== undefined && first !== undefined;

  if (!hasData) {
    return (
      <div className={styles['chart']} ref={ref} data-testid={`chart-${id}-plot`}>
        <p className={styles['empty']} data-testid={`chart-${id}-empty`}>
          {visible.length === 0 && series.length > 0
            ? 'Todas as séries estão ocultas. Use a legenda para mostrá-las.'
            : 'Sem dados no período.'}
        </p>
      </div>
    );
  }

  const dataMax = Math.max(...values, ...thresholds.map((t) => t.value));
  const dataMin = Math.min(...values);
  // 'auto' follows the data, but a flat non-negative series gets a zero baseline instead of a sliver
  const flat = dataMax - dataMin < dataMax * 0.01;
  const lo = stacked
    ? 0
    : props.yMin === 'auto'
      ? flat && dataMin >= 0
        ? 0
        : dataMin
      : (props.yMin ?? 0);
  const hi = props.yMax ?? (dataMax <= lo ? lo + 1 : dataMax * 1.05);
  const scaleY = niceAxis(unit, lo, hi, 5);
  const yLabels = formatAxisTicks(unit, scaleY.ticks);
  const y = linearScale(scaleY.min, scaleY.max, M.top + plotH, M.top);

  const domainEnd = last;
  const domainStart = Math.min(Math.max(domainEnd - rangeMs, first), domainEnd - MIN_SPAN_MS);
  const x = linearScale(domainStart, domainEnd, M.left, M.left + plotW);
  const maxGapPx = (gapMs / (domainEnd - domainStart)) * plotW;
  const xs = times.map((t) => x(t));
  const baseline = y(Math.max(scaleY.min, 0));

  const xTicks = timeTicks(domainStart, domainEnd, plotW < 360 ? 3 : 5);
  const tickLabel = (t: number): string =>
    timeAxis === 'absolute' ? formatClock(t) : formatRelative(domainEnd - t);

  const move = (delta: number): void => {
    // functional update: several key presses before a re-render still add up
    setActive((cur) =>
      cur === null ? times.length - 1 : Math.max(0, Math.min(times.length - 1, cur + delta)),
    );
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') move(-step);
    else if (e.key === 'ArrowRight') move(step);
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(times.length - 1);
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent<SVGRectElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left + M.left;
    // the overlay may be scaled; convert to the chart's own coordinate system
    const scale = box.width > 0 ? plotW / box.width : 1;
    setActive(nearestIndex(xs, M.left + (px - M.left) * scale));
  };

  const rows =
    active === null
      ? []
      : visible.map((s) => ({
          s,
          text: formatValue(unit, s.values[active] ?? null),
        }));
  const extraRows =
    active === null
      ? []
      : tooltipExtras.map((e) => ({ e, text: formatValue(e.unit, e.values[active] ?? null) }));
  const activeTime = active === null ? undefined : times[active];
  const activeX = active === null ? 0 : (xs[active] ?? 0);
  const ttLines = [
    ...rows.map((r) => `${r.text.text} ${r.s.label}`),
    ...extraRows.map((r) => `${r.text.text} ${r.e.label}`),
  ];
  const ttHeader = activeTime === undefined ? '' : formatClock(activeTime);
  const ttWidth = Math.max(ttHeader.length, ...ttLines.map((l) => l.length)) * CHAR_PX + 38;
  const ttHeight = 22 + (rows.length + extraRows.length) * 18;
  const ttX = activeX + 12 + ttWidth > M.left + plotW ? activeX - 12 - ttWidth : activeX + 12;
  const ttY = M.top + 4;

  return (
    <div className={styles['chart']} ref={ref} data-testid={`chart-${id}-plot`}>
      <div
        className={styles['focus']}
        tabIndex={0}
        role="group"
        aria-label={`${props.summary} Use as setas para a esquerda e para a direita para ler os valores.`}
        aria-describedby={active === null ? undefined : `chart-${id}-tooltip`}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((cur) => cur ?? times.length - 1)}
        onBlur={() => setActive(null)}
        data-testid={`chart-${id}-focus`}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
          focusable="false"
          data-testid={`chart-${id}-svg`}
        >
          {scaleY.ticks.map((t, i) => (
            <g key={t}>
              <line
                className={styles['grid']}
                x1={M.left}
                x2={M.left + plotW}
                y1={y(t)}
                y2={y(t)}
              />
              <text
                className={styles['tick']}
                x={M.left - 8}
                y={y(t)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {yLabels[i]}
              </text>
            </g>
          ))}
          <line
            className={styles['axis']}
            x1={M.left}
            x2={M.left + plotW}
            y1={baseline}
            y2={baseline}
          />
          {xTicks.map((t, i) => (
            <text
              key={t}
              className={styles['tick']}
              x={x(t)}
              y={height - 8}
              textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            >
              {tickLabel(t)}
            </text>
          ))}
          {thresholds.map((t) => (
            <g key={t.label}>
              <line
                className={styles['threshold']}
                x1={M.left}
                x2={M.left + plotW}
                y1={y(t.value)}
                y2={y(t.value)}
                strokeDasharray="5 4"
              />
              <text
                className={styles['thresholdLabel']}
                x={M.left + plotW - 4}
                y={y(t.value) - 4}
                textAnchor="end"
              >
                {t.label}
              </text>
            </g>
          ))}
          {visible.map((s, k) => {
            const own = stack === null ? s.values : (stack[k] ?? s.values);
            const toPoints = (source: readonly (number | null)[]): XY[] =>
              times.map((_, i) => {
                const v = source[i] ?? null;
                return { x: xs[i] ?? 0, y: v === null ? null : y(v) };
              });
            const pts: XY[] = toPoints(own);
            const below: XY[] = k > 0 && stack !== null ? toPoints(stack[k - 1] ?? []) : [];
            const lastPoint = [...pts].reverse().find((p) => p.y !== null);
            return (
              <g key={s.id} className={styles['series']} data-slot={s.slot} data-series={s.id}>
                {stack !== null ? (
                  <path
                    className={styles['area']}
                    data-stacked="true"
                    d={bandPath(pts, below, baseline, maxGapPx)}
                  />
                ) : s.area === true ? (
                  <path className={styles['area']} d={areaPath(pts, baseline, maxGapPx)} />
                ) : null}
                <path className={styles['line']} d={linePath(pts, maxGapPx)} fill="none" />
                {lastPoint === undefined || lastPoint.y === null ? null : (
                  <circle className={styles['dot']} cx={lastPoint.x} cy={lastPoint.y} r="4" />
                )}
              </g>
            );
          })}
          {active === null ? null : (
            <g data-testid={`chart-${id}-crosshair`}>
              <line
                className={styles['crosshair']}
                x1={activeX}
                x2={activeX}
                y1={M.top}
                y2={M.top + plotH}
              />
              {visible.map((s, k) => {
                const own = s.values[active] ?? null;
                const v = stack === null ? own : (stack[k]?.[active] ?? null);
                return own === null || v === null ? null : (
                  <circle
                    key={s.id}
                    className={styles['dot']}
                    data-slot={s.slot}
                    cx={activeX}
                    cy={y(v)}
                    r="4.5"
                  />
                );
              })}
              <g id={`chart-${id}-tooltip`} data-testid={`chart-${id}-tooltip`}>
                <rect
                  className={styles['ttBg']}
                  x={ttX}
                  y={ttY}
                  width={ttWidth}
                  height={ttHeight}
                  rx="6"
                />
                <text className={styles['ttHead']} x={ttX + 10} y={ttY + 16}>
                  {ttHeader}
                </text>
                {rows.map((r, i) => (
                  <g key={r.s.id}>
                    <line
                      className={styles['ttKey']}
                      data-slot={r.s.slot}
                      x1={ttX + 10}
                      x2={ttX + 22}
                      y1={ttY + 31 + i * 18}
                      y2={ttY + 31 + i * 18}
                    />
                    <text className={styles['ttRow']} x={ttX + 28} y={ttY + 35 + i * 18}>
                      <tspan
                        className={
                          r.text.value === noData().value ? styles['ttNodata'] : styles['ttValue']
                        }
                      >
                        {r.text.text}
                      </tspan>
                      <tspan className={styles['ttLabel']}> {r.s.label}</tspan>
                    </text>
                  </g>
                ))}
                {extraRows.map((r, i) => (
                  <g key={r.e.id}>
                    <line
                      className={styles['ttExtraKey']}
                      x1={ttX + 13}
                      x2={ttX + 19}
                      y1={ttY + 31 + (rows.length + i) * 18}
                      y2={ttY + 31 + (rows.length + i) * 18}
                    />
                    <text
                      className={styles['ttRow']}
                      x={ttX + 28}
                      y={ttY + 35 + (rows.length + i) * 18}
                    >
                      <tspan
                        className={
                          r.text.value === noData().value ? styles['ttNodata'] : styles['ttValue']
                        }
                      >
                        {r.text.text}
                      </tspan>
                      <tspan className={styles['ttLabel']}> {r.e.label}</tspan>
                    </text>
                  </g>
                ))}
              </g>
            </g>
          )}
          <rect
            className={styles['hit']}
            x={M.left}
            y={M.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setActive(null)}
            data-testid={`chart-${id}-hit`}
          />
        </svg>
      </div>
    </div>
  );
}
