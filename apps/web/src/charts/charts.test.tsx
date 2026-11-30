/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        charts.test.tsx
 * @description Chart checks: line chart paths, keyboard tooltip, legend, table alternative, no-data, bars, sparkline and meter.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarChart } from './BarChart';
import { Gauge } from './Gauge';
import { Sparkline } from './Sparkline';
import { TimeSeriesCard } from './TimeSeriesCard';

const T0 = 1_700_000_000_000;

function chartProps(values: (number | null)[], over: Record<string, unknown> = {}) {
  return {
    id: 'demo',
    title: 'Demo',
    description: 'Descrição',
    times: values.map((_, i) => T0 + i * 2000),
    series: [
      { id: 'a', label: 'Série A', slot: 1 as const, values, area: true },
      {
        id: 'b',
        label: 'Série B',
        slot: 2 as const,
        values: values.map((v) => (v === null ? null : v / 2)),
      },
    ],
    unit: 'reqps' as const,
    gapMs: 6000,
    rangeMs: 300_000,
    timeAxis: 'relative' as const,
    ...over,
  };
}

describe('Sparkline and Gauge', () => {
  it('draws nothing but a placeholder with fewer than two real values', () => {
    const { container } = render(<Sparkline values={[null, 3, null]} testId="s" />);
    expect(container.querySelector('path')).toBeNull();
    expect(screen.getByTestId('s').getAttribute('aria-hidden')).toBe('true');
  });

  it('breaks the sparkline at gaps instead of drawing zeros', () => {
    const { container } = render(<Sparkline values={[1, 2, null, 3, 4]} />);
    const d = container.querySelector('path')?.getAttribute('d') ?? '';
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('exposes the meter semantics and a limit marker; no fill without data', () => {
    const { container, rerender } = render(
      <Gauge percent={42} level="ok" limit={90} label="Capacidade" valueText="4 de 10" />,
    );
    const meter = screen.getByRole('meter');
    expect(meter.getAttribute('aria-valuenow')).toBe('42');
    expect(meter.getAttribute('aria-valuetext')).toBe('4 de 10');
    expect(container.querySelector('.limit')).not.toBeNull();
    rerender(<Gauge percent={null} level="unknown" label="Capacidade" valueText="" />);
    expect(screen.getByRole('meter').hasAttribute('aria-valuenow')).toBe(false);
    expect(screen.getByRole('meter').getAttribute('aria-valuetext')).toBe('sem dados');
    expect(container.querySelector('.fill')).toBeNull();
  });
});

describe('LineChart (through TimeSeriesCard)', () => {
  const values = Array.from({ length: 30 }, (_, i) => 5 + (i % 6));

  it('draws one line path with one command per point for N points', () => {
    const { container } = render(<TimeSeriesCard {...chartProps(values)} />);
    const line = container.querySelector('[data-series="a"] path.line');
    expect(line?.getAttribute('d')?.match(/[ML]/g)).toHaveLength(30);
    expect(container.querySelector('[data-series="a"] path.area')).not.toBeNull();
    expect(screen.getByTestId('chart-demo-svg')).toBeTruthy();
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('breaks the line at a missing value', () => {
    const gappy: (number | null)[] = [...values];
    gappy[10] = null;
    const { container } = render(<TimeSeriesCard {...chartProps(gappy)} />);
    const d = container.querySelector('[data-series="a"] path.line')?.getAttribute('d') ?? '';
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('breaks the line at a time gap (paused or failed collection)', () => {
    const times = values.map((_, i) => T0 + i * 2000 + (i >= 15 ? 60_000 : 0));
    const { container } = render(<TimeSeriesCard {...chartProps(values, { times })} />);
    const d = container.querySelector('[data-series="a"] path.line')?.getAttribute('d') ?? '';
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('shows "sem dados" and never a zero line when nothing was measured', () => {
    const { container } = render(<TimeSeriesCard {...chartProps(values.map(() => null))} />);
    expect(screen.getByTestId('chart-demo-empty').textContent).toContain('Sem dados');
    expect(container.querySelector('path.line')).toBeNull();
    expect(screen.queryByTestId('chart-demo-svg')).toBeNull();
  });

  it('opens a tooltip with every series from the keyboard (arrows, Home, End, Escape)', () => {
    render(<TimeSeriesCard {...chartProps(values)} />);
    const focus = screen.getByTestId('chart-demo-focus');
    expect(screen.queryByTestId('chart-demo-tooltip')).toBeNull();
    fireEvent.focus(focus);
    const tooltip = screen.getByTestId('chart-demo-tooltip');
    expect(tooltip.textContent).toContain('Série A');
    expect(tooltip.textContent).toContain('Série B');
    const last = tooltip.textContent;
    fireEvent.keyDown(focus, { key: 'ArrowLeft' });
    expect(screen.getByTestId('chart-demo-tooltip').textContent).not.toBe(last);
    fireEvent.keyDown(focus, { key: 'Home' });
    const home = screen.getByTestId('chart-demo-tooltip').textContent;
    fireEvent.keyDown(focus, { key: 'ArrowLeft' }); // already at the first point: stays
    expect(screen.getByTestId('chart-demo-tooltip').textContent).toBe(home);
    fireEvent.keyDown(focus, { key: 'End' });
    expect(screen.getByTestId('chart-demo-tooltip').textContent).toBe(last);
    fireEvent.keyDown(focus, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(focus, { key: 'Escape' });
    expect(screen.queryByTestId('chart-demo-tooltip')).toBeNull();
    expect(focus.getAttribute('tabindex')).toBe('0');
  });

  it('shows "sem dados" for a missing value inside the tooltip, not zero', () => {
    const gappy: (number | null)[] = [...values];
    gappy[29] = null;
    render(<TimeSeriesCard {...chartProps(gappy)} />);
    fireEvent.focus(screen.getByTestId('chart-demo-focus'));
    expect(screen.getByTestId('chart-demo-tooltip').textContent).toContain('sem dados');
  });

  it('follows the pointer with the crosshair', () => {
    render(<TimeSeriesCard {...chartProps(values)} />);
    fireEvent.pointerMove(screen.getByTestId('chart-demo-hit'), { clientX: 200, clientY: 50 });
    expect(screen.getByTestId('chart-demo-crosshair')).toBeTruthy();
    fireEvent.pointerLeave(screen.getByTestId('chart-demo-hit'));
    expect(screen.queryByTestId('chart-demo-crosshair')).toBeNull();
  });

  it('toggles a series from the legend and reports when all are hidden', () => {
    const { container } = render(<TimeSeriesCard {...chartProps(values)} />);
    const a = screen.getByTestId('chart-demo-legend-a');
    expect(a.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(a);
    expect(a.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('[data-series="a"]')).toBeNull();
    expect(container.querySelector('[data-series="b"]')).not.toBeNull();
    fireEvent.click(screen.getByTestId('chart-demo-legend-b'));
    expect(screen.getByTestId('chart-demo-empty').textContent).toContain('ocultas');
    fireEvent.click(a);
    expect(container.querySelector('[data-series="a"]')).not.toBeNull();
  });

  it('keeps a stable, duplicate-free Y axis for flat series (memory, zeros)', () => {
    const mib = 1024 * 1024;
    const cases = [
      { unit: 'bytes', yMin: 'auto', v: 48.402344 * mib },
      { unit: 'count', yMin: 0, v: 0 },
      { unit: 'percent', yMin: 0, v: 0 },
      { unit: 'percent', yMin: 0, v: 0.86 },
    ] as const;
    for (const c of cases) {
      const flat = values.map((_, i) => (c.unit === 'bytes' ? c.v + i : c.v));
      const { container, unmount } = render(
        <TimeSeriesCard {...chartProps(flat, { unit: c.unit, yMin: c.yMin })} />,
      );
      const labels = [...container.querySelectorAll('text.tick')]
        .slice(0, 12)
        .map((t) => t.textContent ?? '')
        .filter((t) => t !== '' && !t.includes(':') && !/^(agora|-)/.test(t));
      expect(new Set(labels).size, `${c.unit}/${c.v}`).toBe(labels.length);
      for (const l of labels) expect(l).not.toMatch(/,\d{3,}/);
      unmount();
    }
  });

  it('draws the threshold line with its label', () => {
    render(
      <TimeSeriesCard
        {...chartProps(values, { thresholds: [{ value: 9, label: 'atenção 9' }], unit: 'percent' })}
      />,
    );
    expect(screen.getByText('atenção 9')).toBeTruthy();
  });

  it('offers an accessible table with the same values, newest first, and goes back', () => {
    render(<TimeSeriesCard {...chartProps(values)} />);
    const toggle = screen.getByTestId('chart-demo-table-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Ver como gráfico');
    const table = within(screen.getByTestId('chart-demo-table')).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Horário', 'Série A', 'Série B']);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(31);
    expect(within(table).getByRole('caption' as never, { hidden: true })).toBeTruthy();
    expect(rows[1]?.textContent).toContain('req/s');
    expect(screen.queryByTestId('chart-demo-svg')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId('chart-demo-svg')).toBeTruthy();
  });

  it('writes "sem dados" in table cells without a value', () => {
    render(<TimeSeriesCard {...chartProps([1, null, 3])} />);
    fireEvent.click(screen.getByTestId('chart-demo-table-toggle'));
    expect(screen.getByTestId('chart-demo-table').textContent).toContain('sem dados');
  });

  it('limits the table to the most recent rows', () => {
    const many = Array.from({ length: 100 }, (_, i) => i);
    render(<TimeSeriesCard {...chartProps(many)} />);
    fireEvent.click(screen.getByTestId('chart-demo-table-toggle'));
    expect(within(screen.getByTestId('chart-demo-table')).getAllByRole('row')).toHaveLength(61);
    expect(screen.getByTestId('chart-demo-table').textContent).toContain(
      '60 leituras mais recentes',
    );
  });

  it('shows the absolute time axis when asked', () => {
    const { container } = render(
      <TimeSeriesCard {...chartProps(values, { timeAxis: 'absolute' })} />,
    );
    expect(container.textContent).toMatch(/\d\d:\d\d:\d\d/);
  });
});

describe('LineChart: stacked areas and tooltip extras', () => {
  const a = [1, 2, 3, 4, 5, 6];
  const b = [2, 2, 2, 2, 2, 2];

  it('stacks the series: the top line is the sum, the axis starts at zero and the tooltip keeps each own value', () => {
    const { container } = render(
      <TimeSeriesCard
        {...chartProps(a, {
          stacked: true,
          series: [
            { id: 'a', label: 'Série A', slot: 1 as const, values: a },
            { id: 'b', label: 'Série B', slot: 2 as const, values: b },
          ],
        })}
      />,
    );
    expect(container.querySelectorAll('path[data-stacked="true"]')).toHaveLength(2);
    const top = container.querySelector('[data-series="b"] path.line')?.getAttribute('d') ?? '';
    const bottom = container.querySelector('[data-series="a"] path.line')?.getAttribute('d') ?? '';
    // series b sits above series a: its first point is higher up the screen (smaller y)
    const firstY = (d: string): number => Number(d.split('L')[0]?.replace('M', '').split(' ')[1]);
    expect(firstY(top)).toBeLessThan(firstY(bottom));
    fireEvent.focus(screen.getByTestId('chart-demo-focus'));
    const tooltip = screen.getByTestId('chart-demo-tooltip').textContent ?? '';
    expect(tooltip).toContain('6,0 req/s Série A');
    expect(tooltip).toContain('2,0 req/s Série B');
  });

  it('shows extra readings only in the tooltip', () => {
    render(
      <TimeSeriesCard
        {...chartProps(a, {
          tooltipExtras: [{ id: 'p50', label: 'HTTP p50', values: a, unit: 'seconds' as const }],
        })}
      />,
    );
    fireEvent.focus(screen.getByTestId('chart-demo-focus'));
    expect(screen.getByTestId('chart-demo-tooltip').textContent).toContain('6,0 s HTTP p50');
    // the extra is not a series: it has no legend entry
    expect(screen.queryByTestId('chart-demo-legend-p50')).toBeNull();
  });

  it('uses the neutral slot 4 and the compact header of the chart card', () => {
    render(
      <TimeSeriesCard
        {...chartProps(a, {
          compact: true,
          fill: true,
          series: [
            { id: 'a', label: 'Série A', slot: 3 as const, values: a },
            { id: 'o', label: 'Outros', slot: 4 as const, values: b },
          ],
        })}
      />,
    );
    expect(screen.getByTestId('chart-demo').getAttribute('data-compact')).toBe('true');
    expect(screen.getByTestId('chart-demo-legend-o').getAttribute('data-slot')).toBe('4');
    // the table switch keeps its accessible name even without the visible text
    expect(screen.getByTestId('chart-demo-table-toggle').textContent).toBe('Ver como tabela');
  });
});

describe('BarChart', () => {
  const buckets = [
    { lower: 0, upper: 0.005, count: 90 },
    { lower: 0.005, upper: 0.01, count: 9 },
    { lower: 0.01, upper: Infinity, count: 1 },
  ];

  it('writes count and share on every row and labels the bounds', () => {
    render(<BarChart id="d" buckets={buckets} />);
    const rows = screen.getAllByTestId('chart-d-bar');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('≤ 5,0 ms');
    expect(rows[0]?.textContent).toContain('90');
    expect(rows[0]?.textContent).toContain('90 %');
    expect(rows[2]?.textContent).toContain('> 10 ms');
  });

  it('shows "sem dados" instead of empty bars when nothing was measured', () => {
    render(<BarChart id="d" buckets={[]} />);
    expect(screen.getByTestId('chart-d-empty')).toBeTruthy();
    expect(screen.queryByTestId('chart-d-plot')).toBeNull();
  });
});
