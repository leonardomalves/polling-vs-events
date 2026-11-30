/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ChartCard.tsx
 * @description Chart frame: title, description, clickable legend, accessible table alternative and the time-series card built on it.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useState, type ReactNode } from 'react';
import { formatClock, formatValue, type UnitKind } from '../../domain/format';
import { LineChart, type ChartSeries, type LineChartProps } from './LineChart';

export interface LegendItem {
  id: string;
  label: string;
  slot: 1 | 2 | 3;
}

export interface TableData {
  caption: string;
  firstColumn: string;
  rows: readonly { key: string; cells: readonly string[]; head: string }[];
  columns: readonly string[];
}

const MAX_TABLE_ROWS = 60;

export interface ChartCardProps {
  id: string;
  title: string;
  description: string;
  legend?: readonly LegendItem[];
  table: TableData;
  children: (ctx: { hidden: ReadonlySet<string> }) => ReactNode;
}

export function ChartCard({ id, title, description, legend, table, children }: ChartCardProps) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [tableOpen, setTableOpen] = useState(false);
  const toggleSeries = (seriesId: string): void =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  const titleId = `chart-${id}-title`;
  const shown = table.rows.slice(0, MAX_TABLE_ROWS);

  return (
    <section className="chart-card" aria-labelledby={titleId} data-testid={`chart-${id}`}>
      <header className="chart-head">
        <div>
          <h3 id={titleId}>{title}</h3>
          <p className="chart-desc">{description}</p>
        </div>
        <button
          type="button"
          className="button-ghost"
          aria-expanded={tableOpen}
          aria-controls={`chart-${id}-body`}
          onClick={() => setTableOpen((v) => !v)}
          data-testid={`chart-${id}-table-toggle`}
        >
          {tableOpen ? 'Ver como gráfico' : 'Ver como tabela'}
        </button>
      </header>
      {legend !== undefined && legend.length > 1 ? (
        <ul className="legend" aria-label="Séries (clique para mostrar ou ocultar)">
          {legend.map((item) => {
            const off = hidden.has(item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="legend-item"
                  aria-pressed={!off}
                  onClick={() => toggleSeries(item.id)}
                  data-testid={`chart-${id}-legend-${item.id}`}
                >
                  <svg width="18" height="8" aria-hidden="true" focusable="false">
                    <line
                      className={`legend-key series-${item.slot}${off ? ' off' : ''}`}
                      x1="1"
                      x2="17"
                      y1="4"
                      y2="4"
                    />
                  </svg>
                  <span className={off ? 'legend-text off' : 'legend-text'}>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div id={`chart-${id}-body`}>
        {tableOpen ? (
          <div
            className="table-wrap chart-table"
            role="region"
            aria-label={`Tabela: ${title}`}
            tabIndex={0}
            data-testid={`chart-${id}-table`}
          >
            <table>
              <caption>
                {table.caption}
                {table.rows.length > MAX_TABLE_ROWS
                  ? ` Mostrando as ${MAX_TABLE_ROWS} leituras mais recentes.`
                  : ''}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{table.firstColumn}</th>
                  {table.columns.map((c) => (
                    <th key={c} scope="col" className="num">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={table.columns.length + 1}>Sem dados no período.</td>
                  </tr>
                ) : (
                  shown.map((row) => (
                    <tr key={row.key}>
                      <th scope="row">{row.head}</th>
                      {row.cells.map((cell, i) => (
                        <td key={`${row.key}-${i}`} className="num">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          children({ hidden })
        )}
      </div>
    </section>
  );
}

export interface TimeSeriesCardProps extends Pick<
  LineChartProps,
  'unit' | 'yMin' | 'yMax' | 'thresholds' | 'gapMs' | 'rangeMs' | 'timeAxis'
> {
  id: string;
  title: string;
  description: string;
  times: readonly number[];
  series: readonly ChartSeries[];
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
  const { id, title, description, times, series, unit } = props;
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
          gapMs={props.gapMs}
          rangeMs={props.rangeMs}
          timeAxis={props.timeAxis}
          summary={`Gráfico de linhas: ${title}. Últimos valores, ${latest}.`}
        />
      )}
    </ChartCard>
  );
}
