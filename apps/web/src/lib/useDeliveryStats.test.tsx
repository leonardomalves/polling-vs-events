/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDeliveryStats.test.tsx
 * @description Delivery scoreboard feed: the snapshot is a baseline, later higher changeSeq tickets are measured; counter and scoreboard UI.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelKpis } from '../features/tickets/PanelKpis';
import type { TicketsPageFeed } from '../features/tickets/useTicketsFeed';
import { RequestCounter } from '../features/tickets/RequestCounter';
import type { Ticket } from '../domain/types';
import { fakeApi, makeTicket } from '../test/helpers';
import type { ClientState } from './clientState';
import { createRequestCounter } from './requestCounter';
import { useDeliveryStats } from './useDeliveryStats';

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

function setup(initial: Ticket[], state: ClientState = 'polling') {
  return renderHook(
    (props: { tickets: Ticket[]; state: ClientState }) =>
      useDeliveryStats(props.tickets, props.state, () => Date.now()),
    { initialProps: { tickets: initial, state } },
  );
}

describe('useDeliveryStats', () => {
  it('does not measure the snapshot, only tickets that arrive afterwards', () => {
    const a = makeTicket({ id: 'a', changeSeq: 5, updatedAt: ago(60_000) });
    const { result, rerender } = setup([a]);
    expect(result.current.ready).toBe(true);
    expect(result.current.stats.count).toBe(0);
    const b = makeTicket({ id: 'b', changeSeq: 6, updatedAt: ago(120) });
    rerender({ tickets: [b, a], state: 'polling' });
    expect(result.current.stats.count).toBe(1);
    expect(result.current.stats.p50).toBe(120);
    // the same tickets again are not new
    rerender({ tickets: [b, a], state: 'polling' });
    expect(result.current.stats.count).toBe(1);
  });

  it('measures an update to an existing ticket (higher changeSeq) once', () => {
    const a = makeTicket({ id: 'a', changeSeq: 5, updatedAt: ago(10_000) });
    const { result, rerender } = setup([a]);
    const a2 = makeTicket({ id: 'a', version: 2, changeSeq: 7, updatedAt: ago(40) });
    rerender({ tickets: [a2], state: 'polling' });
    expect(result.current.stats.count).toBe(1);
    expect(result.current.stats.p95).toBe(40);
  });

  it('re-baselines after a snapshot reload and is not ready while loading', () => {
    const { result, rerender } = setup([], 'loading_snapshot');
    expect(result.current.ready).toBe(false);
    rerender({ tickets: [makeTicket({ id: 'a', changeSeq: 3 })], state: 'open' });
    expect(result.current.ready).toBe(true);
    rerender({ tickets: [], state: 'loading_snapshot' });
    expect(result.current.ready).toBe(false);
    const old = makeTicket({ id: 'z', changeSeq: 99, updatedAt: ago(900_000) });
    rerender({ tickets: [old], state: 'open' });
    expect(result.current.stats.count).toBe(0); // the reload is a baseline, not a delivery
  });

  it('slides the window every second', () => {
    const a = makeTicket({ id: 'a', changeSeq: 1 });
    const { result, rerender } = setup([a]);
    rerender({
      tickets: [makeTicket({ id: 'b', changeSeq: 2, updatedAt: ago(10) })],
      state: 'polling',
    });
    expect(result.current.stats.count).toBe(1);
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(result.current.stats.count).toBe(0);
  });
});

function panel(
  delivery: TicketsPageFeed['delivery'],
  intervalMs: number | undefined = undefined,
): TicketsPageFeed {
  return {
    mode: intervalMs === undefined ? 'events' : 'polling',
    feed: { tickets: [], state: 'open', error: null },
    api: fakeApi(),
    counter: createRequestCounter(),
    loaded: true,
    delivery,
    intervalMs,
  } as TicketsPageFeed;
}

const EMPTY = { count: 0, p50: null, p95: null, perSecond: 0, buckets: [], discarded: 0 };

describe('PanelKpis', () => {
  it('shows "sem dados" until ready and documents the clock premise', () => {
    const { rerender } = render(
      <PanelKpis page={panel({ stats: EMPTY, ready: false })} layout="page" ticketCount={0} />,
    );
    expect(screen.getByTestId('stat-delivery-p50-value').textContent).toBe('sem dados');
    expect(screen.getByTestId('delivery-scoreboard').textContent).toContain('mesmo relógio');
    rerender(
      <PanelKpis
        page={panel({
          stats: { count: 3, p50: 38, p95: 50.7, perSecond: 1.5, buckets: [0, 1, 2], discarded: 2 },
          ready: true,
        })}
        layout="page"
        ticketCount={7}
      />,
    );
    expect(screen.getByTestId('stat-delivery-p50-value').textContent).toBe('38 ms');
    expect(screen.getByTestId('stat-delivery-p95-value').textContent).toBe('51 ms');
    expect(screen.getByTestId('stat-delivery-rate-value').textContent).toBe('1,5 ev/s');
    expect(screen.getByTestId('delivery-scoreboard').textContent).toContain(
      '2 leitura(s) descartada(s)',
    );
    expect(screen.getByTestId('stat-delivery-p95').textContent).toContain('3 amostras');
    expect(screen.getByTestId('stat-tickets-value').textContent).toBe('7');
  });

  it('compares polling with its theoretical expectation, labelled as such', () => {
    const stats = { count: 4, p50: 900, p95: 1800, perSecond: 0.4, buckets: [], discarded: 0 };
    render(<PanelKpis page={panel({ stats, ready: true }, 2000)} layout="page" ticketCount={1} />);
    expect(screen.getByTestId('stat-delivery-p50').textContent).toContain('teórico ≈ 1,0 s');
    expect(screen.getByTestId('stat-delivery-p95').textContent).toContain('teórico ≈ 1,9 s');
  });

  it('shows the requests of this panel: rate over 60 s and the total', () => {
    const page = panel({ stats: EMPTY, ready: true });
    page.counter.increment('snapshot');
    page.counter.increment('stream');
    page.counter.increment('metrics');
    render(<PanelKpis page={page} layout="compare" ticketCount={0} />);
    expect(screen.getByTestId('stat-requests-value').textContent).toBe('2 req/min');
    expect(screen.getByTestId('request-count').textContent).toBe('2');
    expect(screen.queryByTestId('stat-tickets')).toBeNull();
  });
});

describe('request counter and /metrics', () => {
  it('keeps the /metrics scrapes out of the total, in a separate line', () => {
    const counter = createRequestCounter();
    render(<RequestCounter counter={counter} />);
    expect(screen.queryByTestId('request-count-metrics')).toBeNull();
    act(() => {
      counter.increment('snapshot');
      counter.increment('metrics');
      counter.increment('metrics');
    });
    expect(screen.getByTestId('request-count-total').textContent).toBe('1');
    expect(screen.getByTestId('request-count-metrics').textContent).toContain('2');
    expect(counter.getSnapshot().total).toBe(1);
  });
});
