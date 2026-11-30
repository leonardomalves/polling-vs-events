/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        dataTable.test.tsx
 * @description UT-082: data table (named keyboard-reachable scroll region, row header, row limit with note, empty state, row attributes).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DataTable, type DataColumn } from './DataTable';

interface Row {
  id: string;
  name: string;
  count: number;
}

const COLUMNS: readonly DataColumn<Row>[] = [
  { key: 'name', header: 'Nome', cell: (r) => r.name, rowHeader: true },
  { key: 'count', header: 'Total', cell: (r) => r.count, align: 'end', mono: true },
];

const rows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `linha ${i}`, count: i }));

function table(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  return (
    <DataTable
      columns={COLUMNS}
      rows={rows(3)}
      rowKey={(r) => r.id}
      caption="Linhas de teste"
      label="Tabela de teste"
      testId="region"
      tableTestId="table"
      rowTestId="row"
      {...props}
    />
  );
}

describe('DataTable (UT-082)', () => {
  it('is a named scroll region reachable by keyboard', () => {
    render(table());
    const region = screen.getByRole('region', { name: 'Tabela de teste' });
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region).toBe(screen.getByTestId('region'));
  });

  it('has column headers with scope, a caption and row headers', () => {
    render(table());
    const grid = screen.getByTestId('table');
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((h) => h.getAttribute('scope')),
    ).toEqual(['col', 'col']);
    expect(within(grid).getByText('Linhas de teste').tagName).toBe('CAPTION');
    const first = within(screen.getAllByTestId('row')[0] as HTMLElement).getAllByRole('rowheader');
    expect(first[0]?.textContent).toBe('linha 0');
  });

  it('hides the caption visually when asked, keeping it for screen readers', () => {
    render(table({ captionHidden: true }));
    expect(screen.getByText('Linhas de teste').className).toContain('sr-only');
  });

  it('renders at most maxRows and explains the cut', () => {
    render(
      table({
        rows: rows(12),
        maxRows: 5,
        truncationNote: (shown, total) => `Mostrando ${shown} de ${total}`,
        truncatedTestId: 'cut',
      }),
    );
    expect(screen.getAllByTestId('row')).toHaveLength(5);
    expect(screen.getByTestId('cut').textContent).toBe('Mostrando 5 de 12');
  });

  it('shows no note when nothing was cut', () => {
    render(
      table({
        maxRows: 5,
        truncationNote: () => 'não deveria aparecer',
        truncatedTestId: 'cut',
      }),
    );
    expect(screen.queryByTestId('cut')).toBeNull();
  });

  it('shows the empty content instead of the table when there are no rows', () => {
    render(table({ rows: [], empty: <p data-testid="empty">Nada por aqui</p> }));
    expect(screen.getByTestId('empty')).toBeTruthy();
    expect(screen.queryByTestId('table')).toBeNull();
  });

  it('still renders the header when there is no empty content', () => {
    render(table({ rows: [] }));
    expect(screen.getByTestId('table')).toBeTruthy();
    expect(screen.queryAllByTestId('row')).toHaveLength(0);
  });

  it('passes data attributes to the rows', () => {
    render(
      table({
        rowProps: (r) => ({
          'data-row-id': r.id,
          'data-fresh': r.count === 1 ? 'true' : undefined,
        }),
      }),
    );
    const all = screen.getAllByTestId('row');
    expect(all[1]?.getAttribute('data-row-id')).toBe('r1');
    expect(all[1]?.getAttribute('data-fresh')).toBe('true');
    expect(all[0]?.hasAttribute('data-fresh')).toBe(false);
  });

  it('aligns numbers to the end and sets them in monospace', () => {
    render(table());
    const cell = within(screen.getAllByTestId('row')[2] as HTMLElement).getAllByRole('cell')[0];
    expect(cell?.getAttribute('data-align')).toBe('end');
    expect(cell?.getAttribute('data-mono')).toBe('true');
  });
});
