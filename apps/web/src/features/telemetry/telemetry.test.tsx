/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetry.test.tsx
 * @description Telemetry feature components: health banner states and the time window and axis controls.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HealthSummary } from '../../domain/thresholds';
import { FlowStrip } from './FlowStrip';
import { AttentionStrip, HealthPill } from './HealthPill';
import { RANGES, TimeRangeControl } from './TimeRangeControl';

describe('HealthPill and AttentionStrip', () => {
  const summary = (health: HealthSummary['health'], label: string, reasons: string[] = []) => ({
    health,
    label,
    reasons,
  });

  it('the pill exposes the state in text and in data attributes', () => {
    render(<HealthPill summary={summary('degraded', 'Degradado')} />);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('degraded');
    expect(screen.getByTestId('health-banner').getAttribute('data-level')).toBe('attention');
    expect(screen.getByTestId('health-label').textContent).toBe('Degradado');
  });

  it('keeps the live region text independent of the reasons and of the ticks', () => {
    const { rerender } = render(<HealthPill summary={summary('degraded', 'Degradado', ['a'])} />);
    const live = screen.getByTestId('health-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    const before = live.textContent;
    rerender(<HealthPill summary={summary('degraded', 'Degradado', ['b', 'c'])} />);
    expect(screen.getByTestId('health-live').textContent).toBe(before);
    rerender(<HealthPill summary={summary('ok', 'Operacional')} />);
    expect(screen.getByTestId('health-live').textContent).toContain('Operacional');
  });

  it('has a "sem dados" state', () => {
    render(<HealthPill summary={summary('no-data', 'Sem dados')} />);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('no-data');
  });

  it('the strip is always there but only has content when something needs attention', () => {
    const { rerender } = render(
      <AttentionStrip summary={summary('ok', 'Operacional')} paused={false} notices={[]} />,
    );
    expect(screen.getByTestId('attention-strip').getAttribute('data-active')).toBe('false');
    expect(screen.queryByTestId('health-reasons')).toBeNull();
    rerender(
      <AttentionStrip
        summary={summary('degraded', 'Degradado', ['buffer de replay: atenção.'])}
        paused={false}
        notices={['API reiniciada há 3 s: contadores e taxas recomeçaram.']}
      />,
    );
    expect(screen.getByTestId('attention-strip').getAttribute('data-active')).toBe('true');
    expect(screen.getByTestId('health-reasons').textContent).toContain('buffer de replay');
    expect(screen.getByTestId('health-reasons').textContent).toContain('API reiniciada');
  });

  it('says that the collection is paused, and shows why there is no data', () => {
    const { rerender } = render(
      <AttentionStrip summary={summary('ok', 'Operacional')} paused notices={[]} />,
    );
    expect(screen.getByTestId('health-reasons').textContent).toContain('Coleta pausada');
    rerender(
      <AttentionStrip
        summary={summary('no-data', 'Sem dados', ['A última coleta falhou ou está atrasada.'])}
        paused={false}
        notices={[]}
      />,
    );
    expect(screen.getByTestId('attention-strip').getAttribute('data-level')).toBe('unknown');
    expect(screen.getByTestId('health-reasons').textContent).toContain('falhou');
  });
});

describe('FlowStrip', () => {
  const steps = [
    {
      id: 'post',
      label: 'POST → Postgres',
      measure: 'escritas',
      value: '20,0',
      unit: 'q/s',
      note: undefined,
    },
    {
      id: 'sse',
      label: 'SSE enviados',
      measure: 'frames',
      value: '58,4',
      unit: 'frames/s',
      note: '3 clientes',
    },
  ] as const;

  it('draws the steps with their rates and the arrow between them', () => {
    render(<FlowStrip steps={steps} stale={false} />);
    expect(screen.getByTestId('flow-post-value').textContent).toBe('20,0');
    expect(screen.getByTestId('flow-sse').textContent).toContain('3 clientes');
    expect(screen.getByRole('region', { name: /Fluxo de um evento/ })).toBeTruthy();
    expect(document.querySelectorAll('li[aria-hidden="true"]')).toHaveLength(1);
  });

  it('does not present stale rates as current', () => {
    render(<FlowStrip steps={steps} stale />);
    expect(screen.queryByTestId('flow-post-value')).toBeNull();
    expect(screen.getAllByText('desatualizado')).toHaveLength(2);
    expect(screen.getByTestId('event-flow').getAttribute('data-stale')).toBe('true');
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
