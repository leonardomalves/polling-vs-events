/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.test.tsx
 * @description Component checks: tile states with text and icon, line chart paths, keyboard tooltip, legend, table alternative, no-data.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatValue, noData } from '../../domain/format';
import type { HealthSummary } from '../../domain/thresholds';
import { BarChart } from './BarChart';
import { TimeSeriesCard } from './ChartCard';
import { Gauge } from './Gauge';
import { HealthBanner } from './HealthBanner';
import { Sparkline } from './Sparkline';
import { StatTile } from './StatTile';
import { RANGES, TimeRangeControl } from './TimeRangeControl';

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

describe('StatTile', () => {
  it.each([
    ['ok', 'Normal'],
    ['attention', 'Atenção'],
    ['critical', 'Crítico'],
    ['unknown', 'Sem dados'],
  ] as const)('state %s is written as text and drawn as an icon', (level, text) => {
    const { container } = render(
      <StatTile id="x" label="Métrica" formatted={formatValue('reqps', 1.5)} level={level} />,
    );
    const chip = screen.getByTestId('stat-x-level');
    expect(chip.textContent).toContain(text);
    expect(chip.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('stat-x').getAttribute('data-level')).toBe(level);
    expect(container.querySelector('[style]')).toBeNull(); // CSP: no inline style attributes
  });

  it('shows value and unit, and "sem dados" instead of zero', () => {
    const { rerender } = render(
      <StatTile id="x" label="M" formatted={formatValue('reqps', 3.97)} level="ok" />,
    );
    expect(screen.getByTestId('stat-x-value').textContent).toBe('3,97 req/s');
    rerender(<StatTile id="x" label="M" formatted={noData()} level="unknown" />);
    expect(screen.getByTestId('stat-x-value').textContent).toBe('sem dados');
    expect(screen.getByTestId('stat-x-value').textContent).not.toContain('0');
  });

  it('renders the trend as text, an optional detail line and the sparkline', () => {
    render(
      <StatTile
        id="x"
        label="M"
        formatted={formatValue('percent', 2)}
        level="ok"
        trend={{ direction: 'up', changePct: 25 }}
        detail="de 10.000"
        spark={[1, 2, 3]}
      />,
    );
    expect(screen.getByTestId('stat-x-trend').textContent).toBe('subindo 25 %');
    expect(screen.getByText('de 10.000')).toBeTruthy();
    expect(screen.getByTestId('stat-x').querySelector('svg.spark')).not.toBeNull();
  });

  it('can hide the state chip for tiles without a limit', () => {
    render(<StatTile id="x" label="M" formatted={noData()} level="ok" showLevel={false} />);
    expect(screen.queryByTestId('stat-x-level')).toBeNull();
  });
});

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
    expect(container.querySelector('.gauge-limit')).not.toBeNull();
    rerender(<Gauge percent={null} level="unknown" label="Capacidade" valueText="" />);
    expect(screen.getByRole('meter').hasAttribute('aria-valuenow')).toBe(false);
    expect(screen.getByRole('meter').getAttribute('aria-valuetext')).toBe('sem dados');
    expect(container.querySelector('.gauge-fill')).toBeNull();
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
    expect(rows[0]?.textContent).toContain('≤ 5 ms');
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

describe('HealthBanner', () => {
  const summary = (health: HealthSummary['health'], label: string, reasons: string[] = []) => ({
    health,
    label,
    reasons,
  });

  it('exposes the state and lists reasons', () => {
    render(
      <HealthBanner
        summary={summary('degraded', 'Degradado', ['buffer de replay: atenção.'])}
        paused={false}
      />,
    );
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('degraded');
    expect(screen.getByTestId('health-label').textContent).toBe('Degradado');
    expect(screen.getByTestId('health-reasons').textContent).toContain('buffer de replay');
  });

  it('keeps the live region text independent of the reasons and of the ticks', () => {
    const { rerender } = render(
      <HealthBanner summary={summary('degraded', 'Degradado', ['a'])} paused={false} />,
    );
    const live = screen.getByTestId('health-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    const before = live.textContent;
    rerender(
      <HealthBanner summary={summary('degraded', 'Degradado', ['b', 'c'])} paused={false} />,
    );
    expect(screen.getByTestId('health-live').textContent).toBe(before);
    rerender(<HealthBanner summary={summary('ok', 'Operacional')} paused />);
    expect(screen.getByTestId('health-live').textContent).toContain('Operacional');
    expect(screen.getByTestId('health-banner').textContent).toContain('Coleta pausada');
  });

  it('has a "sem dados" state', () => {
    render(<HealthBanner summary={summary('no-data', 'Sem dados')} paused={false} />);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('no-data');
  });
});

describe('TimeRangeControl', () => {
  it('marks the selected window, offers 1, 5 and 15 minutes and reports changes', () => {
    const picked: string[] = [];
    const axes: string[] = [];
    render(
      <TimeRangeControl
        value="5m"
        onChange={(id) => picked.push(id)}
        axis="relative"
        onAxisChange={(a) => axes.push(a)}
      />,
    );
    expect(RANGES.map((r) => r.ms)).toEqual([60_000, 300_000, 900_000]);
    expect(screen.getByTestId('range-5m').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('range-1m').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('range-15m'));
    fireEvent.click(screen.getByTestId('axis-absolute'));
    expect(picked).toEqual(['15m']);
    expect(axes).toEqual(['absolute']);
  });
});
