/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        kpiCard.test.tsx
 * @description UT-081: KPI card states (ok is silent, attention and critical carry icon and text), no-data, variants and accessibility wiring.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Activity } from 'lucide-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KpiCard } from './KpiCard';
import { KpiStrip } from './KpiStrip';

describe('KpiCard (UT-081)', () => {
  it('ok is silent: no chip, no live region', () => {
    const { container } = render(<KpiCard id="x" label="Tráfego" value="3,97" unit="req/s" />);
    expect(screen.queryByTestId('stat-x-level')).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[aria-live]')).toBeNull();
    expect(screen.getByTestId('stat-x').getAttribute('data-level')).toBe('ok');
  });

  it.each([
    ['attention', 'Atenção'],
    ['critical', 'Crítico'],
  ] as const)(
    '%s shows a chip with an icon shape and the text, announced politely',
    (level, text) => {
      render(<KpiCard id="x" label="Métrica" value="1" level={level} />);
      const chip = screen.getByTestId('stat-x-level');
      expect(chip.textContent).toContain(text);
      expect(chip.querySelector('svg')).not.toBeNull();
      expect(chip.getAttribute('role')).toBe('status');
      expect(screen.getByTestId('stat-x').getAttribute('data-level')).toBe(level);
    },
  );

  it('draws a different shape for attention and critical (never color alone)', () => {
    const shapes = (['attention', 'critical'] as const).map((level) => {
      const { container, unmount } = render(<KpiCard id="x" label="M" value="1" level={level} />);
      const d = container.querySelector('[data-testid="stat-x-level"] svg path')?.getAttribute('d');
      unmount();
      return d;
    });
    expect(shapes[0]).toBeTruthy();
    expect(shapes[0]).not.toBe(shapes[1]);
  });

  it('shows value and unit as one reading', () => {
    render(<KpiCard id="x" label="M" value="3,97" unit="req/s" />);
    expect(screen.getByTestId('stat-x-value').textContent).toBe('3,97 req/s');
  });

  it('without data reads "sem dados", waits for the first collection and keeps a dashed placeholder', () => {
    render(<KpiCard id="x" label="M" value="12" unit="ms" noData level="attention" />);
    const value = screen.getByTestId('stat-x-value');
    expect(value.textContent).toBe('sem dados');
    expect(value.textContent).not.toContain('12');
    expect(screen.getByTestId('stat-x').textContent).toContain('aguardando a 1ª coleta');
    expect(screen.getByTestId('stat-x-spark').querySelector('line')).not.toBeNull();
    // no data never receives a state chip, even if a level slipped through
    expect(screen.queryByTestId('stat-x-level')).toBeNull();
    expect(screen.getByTestId('stat-x').getAttribute('data-level')).toBe('unknown');
  });

  it('keeps the same structure with and without data (same variant, same slots)', () => {
    const base = { id: 'x', label: 'M', value: '1', unit: 'ms', icon: Activity } as const;
    const { rerender } = render(<KpiCard {...base} />);
    const withData = screen.getByTestId('stat-x');
    const variantWith = withData.getAttribute('data-variant');
    const childrenWith = withData.children.length;
    rerender(<KpiCard {...base} noData />);
    const without = screen.getByTestId('stat-x');
    expect(without.getAttribute('data-variant')).toBe(variantWith);
    expect(without.children.length).toBe(childrenWith);
  });

  it('offers the three variants and the icon capsule only outside the compact one', () => {
    const { rerender } = render(<KpiCard id="x" label="M" value="1" icon={Activity} />);
    expect(screen.getByTestId('stat-x').getAttribute('data-variant')).toBe('default');
    expect(screen.getByTestId('stat-x').querySelector('svg')).not.toBeNull();
    rerender(<KpiCard id="x" label="M" value="1" icon={Activity} variant="hero" entity="events" />);
    expect(screen.getByTestId('stat-x').getAttribute('data-variant')).toBe('hero');
    expect(screen.getByTestId('stat-x').getAttribute('data-entity')).toBe('events');
    rerender(<KpiCard id="x" label="M" value="1" icon={Activity} variant="compact" />);
    expect(screen.getByTestId('stat-x').getAttribute('data-variant')).toBe('compact');
    expect(screen.getByTestId('stat-x').querySelector('svg')).toBeNull();
  });

  it('renders trend as text, a short context line and the sparkline slot', () => {
    render(
      <KpiCard
        id="x"
        label="M"
        value="2"
        trend={{ direction: 'up', text: 'subindo 25 %' }}
        context="de 10.000"
        spark={<svg data-testid="spark" />}
      />,
    );
    expect(screen.getByTestId('stat-x-trend').textContent).toBe('subindo 25 %');
    expect(screen.getByText('de 10.000')).toBeTruthy();
    expect(within(screen.getByTestId('stat-x-spark')).getByTestId('spark')).toBeTruthy();
  });

  it('puts the meter in place of the sparkline', () => {
    render(
      <KpiCard
        id="x"
        label="M"
        value="2"
        spark={<svg data-testid="spark" />}
        meter={<div data-testid="meter" />}
      />,
    );
    expect(screen.getByTestId('meter')).toBeTruthy();
    expect(screen.queryByTestId('spark')).toBeNull();
  });

  it('names the article by its label and describes it with the help text', () => {
    render(<KpiCard id="x" label="Latência p95" value="1" help="Atenção acima de 50 ms." />);
    const article = screen.getByRole('article', { name: 'Latência p95' });
    const describedBy = article.getAttribute('aria-describedby') ?? '';
    expect(describedBy).not.toBe('');
    expect(document.getElementById(describedBy)?.textContent).toBe('Atenção acima de 50 ms.');
    expect(document.getElementById(describedBy)?.getAttribute('role')).toBe('tooltip');
  });

  it('a stale card is dimmed, says "desatualizado" and does not show the last value as current', () => {
    render(<KpiCard id="x" label="M" value="12" unit="ms" stale level="critical" />);
    const card = screen.getByTestId('stat-x');
    expect(card.getAttribute('data-stale')).toBe('true');
    expect(card.getAttribute('data-level')).toBe('unknown');
    expect(screen.getByTestId('stat-x-value').textContent).toBe('desatualizado');
    expect(card.textContent).not.toContain('12');
    expect(screen.queryByTestId('stat-x-level')).toBeNull();
  });

  it('has a "cell" variant for strips and an emphasis for the highlighted one', () => {
    render(
      <KpiCard
        id="x"
        label="M"
        value="1"
        icon={Activity}
        variant="cell"
        emphasis
        entity="polling"
      />,
    );
    const card = screen.getByTestId('stat-x');
    expect(card.getAttribute('data-variant')).toBe('cell');
    expect(card.getAttribute('data-emphasis')).toBe('true');
    expect(card.getAttribute('data-entity')).toBe('polling');
  });

  it('accepts a node as context and a custom waiting text', () => {
    render(
      <KpiCard
        id="x"
        label="M"
        value="1"
        noData
        waitingText="amostra insuficiente"
        context={<output data-testid="ctx">total 3</output>}
      />,
    );
    expect(screen.getByTestId('stat-x').textContent).toContain('amostra insuficiente');
    const { unmount } = render(
      <KpiCard id="y" label="M" value="1" context={<output data-testid="ctx">total 3</output>} />,
    );
    expect(screen.getByTestId('ctx').textContent).toBe('total 3');
    unmount();
  });

  it('puts the help on a focusable info button that Escape dismisses', () => {
    render(<KpiCard id="x" label="Entrega p50" value="1" help="Premissa do relógio." />);
    const info = screen.getByTestId('stat-x-info');
    expect(info.tagName).toBe('BUTTON');
    expect(info.getAttribute('aria-label')).toBe('Mais informações: Entrega p50');
    expect(document.getElementById(info.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Premissa do relógio.',
    );
    fireEvent.keyDown(info, { key: 'Escape' });
    expect(screen.getByTestId('stat-x').getAttribute('data-tip-dismissed')).toBe('true');
    fireEvent.mouseLeave(screen.getByTestId('stat-x'));
    expect(screen.getByTestId('stat-x').getAttribute('data-tip-dismissed')).toBeNull();
    fireEvent.keyDown(info, { key: 'Escape' });
    fireEvent.blur(info);
    expect(screen.getByTestId('stat-x').getAttribute('data-tip-dismissed')).toBeNull();
  });

  it('has no inline style attribute (CSP)', () => {
    const { container } = render(
      <KpiStrip label="Indicadores">
        <KpiCard id="a" label="A" value="1" variant="compact" />
        <KpiCard id="b" label="B" value="2" variant="compact" level="critical" />
      </KpiStrip>,
    );
    expect(container.querySelector('[style]')).toBeNull();
    expect(screen.getByRole('group', { name: 'Indicadores' })).toBeTruthy();
  });
});
