/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ChartCard.tsx
 * @description Chart frame: title, description, clickable legend and an accessible table alternative with the same values.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { ChartLine, Table } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../Button';
import styles from './ChartCard.module.css';
import { DataTable, type DataColumn } from './DataTable';

export interface LegendItem {
  id: string;
  label: string;
  /** Categorical color slot (1 to 3; 4 is the neutral one, for "others"). */
  slot: 1 | 2 | 3 | 4;
}

export interface TableRowData {
  key: string;
  head: string;
  cells: readonly string[];
}

export interface TableData {
  caption: string;
  firstColumn: string;
  columns: readonly string[];
  rows: readonly TableRowData[];
}

export const MAX_TABLE_ROWS = 60;

export interface ChartCardProps {
  id: string;
  title: string;
  /** One short line that fits the header whole (no CSS cut). */
  description: string;
  /** The long explanation: native tooltip of the description and read by assistive technology. */
  help?: string;
  legend?: readonly LegendItem[];
  table: TableData;
  /** True when a parent gives the card a definite height and the plot should fill it. */
  fill?: boolean;
  /** One header line: the legend moves next to the title and the table switch keeps only its icon. */
  compact?: boolean;
  /** With `compact`, the legend sits in the header line instead of under it (for a short legend). */
  legendInline?: boolean;
  children: (ctx: { hidden: ReadonlySet<string> }) => ReactNode;
}

export function ChartCard({
  id,
  title,
  description,
  help,
  legend,
  table,
  fill = false,
  compact = false,
  legendInline = false,
  children,
}: ChartCardProps) {
  const uid = useId();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [tableOpen, setTableOpen] = useState(false);
  const toggleSeries = (seriesId: string): void =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  const titleId = `${uid}-title`;
  const bodyId = `${uid}-body`;

  const columns: DataColumn<TableRowData>[] = [
    {
      key: 'head',
      header: table.firstColumn,
      cell: (row) => row.head,
      rowHeader: true,
      mono: true,
    },
    ...table.columns.map((name, index): DataColumn<TableRowData> => ({
      key: `c${index}`,
      header: name,
      align: 'end',
      mono: true,
      cell: (row) => row.cells[index] ?? '',
    })),
  ];
  const caption =
    table.rows.length > MAX_TABLE_ROWS
      ? `${table.caption} Mostrando as ${MAX_TABLE_ROWS} leituras mais recentes.`
      : table.caption;

  const legendEl =
    legend !== undefined && legend.length > 1 ? (
      <ul className={styles['legend']} aria-label="Séries (clique para mostrar ou ocultar)">
        {legend.map((item) => {
          const off = hidden.has(item.id);
          return (
            <li key={item.id}>
              <button
                type="button"
                className={styles['legendItem']}
                aria-pressed={!off}
                onClick={() => toggleSeries(item.id)}
                data-slot={item.slot}
                data-testid={`chart-${id}-legend-${item.id}`}
              >
                <svg width="18" height="8" aria-hidden="true" focusable="false">
                  <line
                    className={styles['key']}
                    data-off={off ? 'true' : undefined}
                    x1="1"
                    x2="17"
                    y1="4"
                    y2="4"
                  />
                </svg>
                <span className={styles['legendText']} data-off={off ? 'true' : undefined}>
                  {item.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    ) : null;

  return (
    <section
      className={styles['card']}
      aria-labelledby={titleId}
      {...(help === undefined ? {} : { 'aria-describedby': `${uid}-help` })}
      data-testid={`chart-${id}`}
      data-fill={fill ? 'true' : undefined}
      data-compact={compact ? 'true' : undefined}
      data-legend-inline={compact && legendInline ? 'true' : undefined}
    >
      <header className={styles['head']}>
        <div className={styles['titles']}>
          <h3 id={titleId} className={styles['title']}>
            {title}
          </h3>
          <p className={styles['description']} {...(help === undefined ? {} : { title: help })}>
            {description}
          </p>
          {help === undefined ? null : (
            <span id={`${uid}-help`} className="sr-only">
              {help}
            </span>
          )}
        </div>
        {compact && legendInline ? legendEl : null}
        <Button
          variant="ghost"
          size="sm"
          icon={tableOpen ? ChartLine : Table}
          aria-expanded={tableOpen}
          aria-controls={bodyId}
          onClick={() => setTableOpen((value) => !value)}
          data-testid={`chart-${id}-table-toggle`}
        >
          <span className={compact ? 'sr-only' : undefined}>
            {tableOpen ? 'Ver como gráfico' : 'Ver como tabela'}
          </span>
        </Button>
      </header>
      {compact && legendInline ? null : legendEl}
      <div id={bodyId} className={styles['body']} data-mode={tableOpen ? 'table' : 'plot'}>
        {tableOpen ? (
          <DataTable
            columns={columns}
            rows={table.rows}
            rowKey={(row) => row.key}
            caption={caption}
            label={`Tabela: ${title}`}
            maxRows={MAX_TABLE_ROWS}
            empty={<p className={styles['description']}>Sem dados no período.</p>}
            className={styles['tableRegion']}
            testId={`chart-${id}-table`}
          />
        ) : (
          children({ hidden })
        )}
      </div>
    </section>
  );
}
