/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        DataTable.tsx
 * @description Data table: sticky header, 32 px rows, row limit with a note, scroll region reachable by keyboard and named.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import { cx } from '../cx';
import type { DataAttributes } from '../types';
import styles from './DataTable.module.css';

export interface DataColumn<Row> {
  key: string;
  header: string;
  cell(row: Row): ReactNode;
  align?: 'start' | 'end';
  /** Monospace with tabular figures (numbers, ids, clock times). */
  mono?: boolean;
  /** The cell names the row for assistive technology (th scope="row"). */
  rowHeader?: boolean;
  /** Long text is cut with an ellipsis. */
  truncate?: boolean;
}

export interface DataTableProps<Row> {
  columns: readonly DataColumn<Row>[];
  rows: readonly Row[];
  rowKey(row: Row): string;
  /** Table caption (read by screen readers; visible unless captionHidden). */
  caption: string;
  captionHidden?: boolean;
  /** Accessible name of the scroll region. */
  label: string;
  /** Rows beyond this limit are not rendered. */
  maxRows?: number;
  /** Note shown under the table when the limit cut rows, e.g. "Mostrando 200 de 340". */
  truncationNote?(shown: number, total: number): string;
  /** Replaces the table when there are no rows. */
  empty?: ReactNode;
  rowProps?(row: Row): DataAttributes;
  testId?: string;
  tableTestId?: string;
  rowTestId?: string;
  truncatedTestId?: string;
  className?: string | undefined;
}

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  caption,
  captionHidden = false,
  label,
  maxRows,
  truncationNote,
  empty,
  rowProps,
  testId,
  tableTestId,
  rowTestId,
  truncatedTestId,
  className,
}: DataTableProps<Row>) {
  if (rows.length === 0 && empty !== undefined) return <>{empty}</>;
  const visible = maxRows === undefined ? rows : rows.slice(0, maxRows);
  const truncated = visible.length < rows.length;
  return (
    <>
      <div
        className={cx(styles['region'], className)}
        role="region"
        aria-label={label}
        tabIndex={0}
        {...(testId === undefined ? {} : { 'data-testid': testId })}
      >
        <table
          className={styles['table']}
          {...(tableTestId === undefined ? {} : { 'data-testid': tableTestId })}
        >
          <caption className={captionHidden ? 'sr-only' : styles['caption']}>{caption}</caption>
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={styles['th']}
                  data-align={col.align === 'end' ? 'end' : undefined}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={rowKey(row)}
                {...(rowProps === undefined ? {} : rowProps(row))}
                {...(rowTestId === undefined ? {} : { 'data-testid': rowTestId })}
              >
                {columns.map((col) => {
                  const content = col.cell(row);
                  // a cell that may be cut with an ellipsis always carries its full text
                  const full =
                    col.truncate === true &&
                    (typeof content === 'string' || typeof content === 'number')
                      ? String(content)
                      : undefined;
                  const common = {
                    title: full,
                    className: cx(styles['td'], col.rowHeader === true && styles['rowHeader']),
                    'data-align': col.align === 'end' ? 'end' : undefined,
                    'data-mono': col.mono === true ? 'true' : undefined,
                    'data-truncate': col.truncate === true ? 'true' : undefined,
                  };
                  return col.rowHeader === true ? (
                    <th key={col.key} scope="row" {...common}>
                      {content}
                    </th>
                  ) : (
                    <td key={col.key} {...common}>
                      {content}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {truncated && truncationNote !== undefined ? (
        <p
          className={styles['note']}
          {...(truncatedTestId === undefined ? {} : { 'data-testid': truncatedTestId })}
        >
          {truncationNote(visible.length, rows.length)}
        </p>
      ) : null}
    </>
  );
}
