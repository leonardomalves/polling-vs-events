/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TimeSeriesCard.tsx
 * @description Time-series card: the generic chart frame of the UI layer filled with a line chart and its table alternative.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { formatClock, formatValue, type UnitKind } from '../domain/format';
import { ChartCard, type TableData } from '../ui/patterns/ChartCard';
import { LineChart, type ChartSeries, type LineChartProps } from './LineChart';

export interface TimeSeriesCardProps extends Pick<
  LineChartProps,
  | 'unit'
  | 'yMin'
  | 'yMax'
  | 'thresholds'
  | 'stacked'
  | 'tooltipExtras'
  | 'gapMs'
  | 'rangeMs'
  | 'timeAxis'
> {
  id: string;
  title: string;
  description: string;
  help?: string;
  times: readonly number[];
  series: readonly ChartSeries[];
  /** The parent gives the card a definite height and the plot fills it. */
  fill?: boolean;
  /** One-line header (see ChartCard). */
  compact?: boolean;
  legendInline?: boolean;
}

/** Table rows (newest first) with every series formatted in the chart's unit. */
export function seriesTable(
  title: string,
  times: readonly number[],
  series: readonly ChartSeries[],
  unit: UnitKind,
): TableData {
  const rows = times
    .map((t, i) => ({
      key: String(t),
      head: formatClock(t),
      cells: series.map((s) => formatValue(unit, s.values[i] ?? null).text),
    }))
    .reverse();
  return {
    caption: `${title}: valores coletados, mais recentes primeiro.`,
    firstColumn: 'Horário',
    columns: series.map((s) => s.label),
    rows,
  };
}

export function TimeSeriesCard(props: TimeSeriesCardProps) {
  const {
    id,
    title,
    description,
    help,
    times,
    series,
    unit,
    fill = false,
    compact = false,
    legendInline = false,
  } = props;
  const latest = series
    .map(
      (s) =>
        `${s.label}: ${formatValue(unit, [...s.values].reverse().find((v) => v !== null) ?? null).text}`,
    )
    .join('; ');
  return (
    <ChartCard
      id={id}
      title={title}
      description={description}
      {...(help === undefined ? {} : { help })}
      fill={fill}
      compact={compact}
      legendInline={legendInline}
      legend={series.map((s) => ({ id: s.id, label: s.label, slot: s.slot }))}
      table={seriesTable(title, times, series, unit)}
    >
      {({ hidden }) => (
        <LineChart
          id={id}
          times={times}
          series={series}
          hidden={hidden}
          unit={unit}
          {...(props.yMin === undefined ? {} : { yMin: props.yMin })}
          {...(props.yMax === undefined ? {} : { yMax: props.yMax })}
          {...(props.thresholds === undefined ? {} : { thresholds: props.thresholds })}
          {...(props.stacked === undefined ? {} : { stacked: props.stacked })}
          {...(props.tooltipExtras === undefined ? {} : { tooltipExtras: props.tooltipExtras })}
          gapMs={props.gapMs}
          rangeMs={props.rangeMs}
          timeAxis={props.timeAxis}
          summary={`Gráfico de linhas: ${title}. Últimos valores, ${latest}.`}
        />
      )}
    </ChartCard>
  );
}
