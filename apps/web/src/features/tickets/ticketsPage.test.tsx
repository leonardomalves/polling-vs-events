/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ticketsPage.test.tsx
 * @description The parametrised ticket page: each mode uses only its own data source, keeps its test ids and reports the API state; view helpers.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebConfig } from '../../domain/config';
import { FakeEventSource, eventFor, makeTicket, page } from '../../test/helpers';
import { TicketsPage } from './TicketsPage';
import {
  CONNECTION_LABELS,
  MODE_COPY,
  deliveryContexts,
  describeChanges,
  expectedPollingDelivery,
  formatInterval,
  formatTime,
  samplesText,
  ticketsApiStatus,
  worstApiStatus,
} from './ticketsView';
import { useEverLoaded } from './useTicketsFeed';

const CONFIG: WebConfig = {
  apiBaseUrl: 'http://api.test',
  pollingIntervalMs: 1000,
  telemetryIntervalMs: 2000,
  eventsResyncSeconds: 0,
  resetJitterMs: 0,
  snapshotLimit: 100,
};

let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
  fetchFn = vi.fn<typeof fetch>((input) => {
    const url = String(input);
    return Promise.resolve(
      json(
        url.includes('since=')
          ? page([], 10)
          : page([makeTicket({ id: 'a', changeSeq: 10, title: 'Primeiro ticket' })]),
      ),
    );
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const options = () => ({
  config: CONFIG,
  fetchFn,
  createEventSource: (url: string) => new FakeEventSource(url),
});

describe('TicketsPage', () => {
  it('polling mode loads the snapshot, polls by interval and never opens a stream', async () => {
    render(<TicketsPage mode="polling" options={options()} />);
    expect(screen.getByTestId('page-polling')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Modo A · Polling');
    expect(screen.getByText('GET /tickets?since a cada 1 s')).toBeTruthy();
    await flush();
    expect(screen.getByTestId('connection-status').getAttribute('data-state')).toBe('polling');
    expect(screen.getAllByTestId('ticket-row')).toHaveLength(1);
    expect(screen.getByTestId('request-count-snapshot').textContent).toBe('1');
    expect(screen.getByTestId('request-count-poll').textContent).toBe('0');
    await flush(1000);
    await flush(1000);
    expect(Number(screen.getByTestId('request-count-poll').textContent)).toBeGreaterThanOrEqual(2);
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(screen.getByTestId('request-count-stream').textContent).toBe('0');
  });

  it('events mode loads the snapshot, opens one stream and does not poll', async () => {
    render(<TicketsPage mode="events" options={options()} />);
    expect(screen.getByTestId('page-events')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Modo B · Eventos');
    await flush();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.last.url).toBe('http://api.test/stream?lastEventId=10');
    act(() => FakeEventSource.last.open());
    expect(screen.getByTestId('connection-status').getAttribute('data-state')).toBe('open');
    act(() => {
      FakeEventSource.last.emit(
        'ticket',
        eventFor(makeTicket({ id: 'b', changeSeq: 11, title: 'Segundo ticket' })),
      );
    });
    expect(screen.getAllByTestId('ticket-row')).toHaveLength(2);
    await flush(5000);
    expect(screen.getByTestId('request-count-poll').textContent).toBe('0');
    expect(screen.getByTestId('request-count-stream').textContent).toBe('1');
    expect(fetchFn.mock.calls.every((c) => !String(c[0]).includes('since='))).toBe(true);
  });

  it('keeps the delivery scoreboard and the demo button on both modes', async () => {
    for (const mode of ['polling', 'events'] as const) {
      const { unmount } = render(<TicketsPage mode={mode} options={options()} />);
      await flush();
      expect(screen.getByTestId('delivery-scoreboard')).toBeTruthy();
      expect(screen.getByTestId('stat-delivery-p95')).toBeTruthy();
      expect(screen.getByTestId('new-ticket-button')).toBeTruthy();
      expect(screen.getByTestId('request-counter')).toBeTruthy();
      unmount();
    }
  });
});

describe('useEverLoaded', () => {
  it('turns true when the first snapshot is in and stays true on a later reload', () => {
    const { result, rerender } = renderHook(({ state }) => useEverLoaded(state), {
      initialProps: { state: 'loading_snapshot' as Parameters<typeof useEverLoaded>[0] },
    });
    expect(result.current).toBe(false);
    rerender({ state: 'open' });
    expect(result.current).toBe(true);
    rerender({ state: 'loading_snapshot' });
    expect(result.current).toBe(true);
  });
});

describe('ticketsView', () => {
  it('has copy for both modes', () => {
    expect(MODE_COPY.polling.endpoint(5000)).toBe('GET /tickets?since a cada 5 s');
    expect(MODE_COPY.polling.endpoint(500)).toBe('GET /tickets?since a cada 500 ms');
    expect(MODE_COPY.polling.endpoint()).toBe('GET /tickets?since');
    expect(MODE_COPY.events.endpoint()).toContain('SSE');
    expect(MODE_COPY.polling.steps[0]).toContain('intervalo fixo');
    expect(MODE_COPY.events.steps[0]).toContain('SSE');
    expect(MODE_COPY.polling.steps).toHaveLength(3);
    expect(formatInterval(1500)).toBe('1,5 s');
  });

  it('derives the theoretical polling delivery from the interval', () => {
    expect(expectedPollingDelivery(2000)).toEqual({ p50Ms: 1000, p95Ms: 1900 });
  });

  it('writes the delivery contexts per layout and mode', () => {
    expect(samplesText(1)).toBe('1 amostra');
    expect(samplesText(12)).toBe('12 amostras');
    const base = { intervalMs: 2000, count: 12 } as const;
    expect(deliveryContexts({ ...base, layout: 'compare', mode: 'polling' })).toEqual({
      p50: 'teórico ≈ 1,0 s',
      p95: '12 amostras',
    });
    expect(deliveryContexts({ ...base, layout: 'page', mode: 'polling' })).toEqual({
      p50: '12 amostras · teórico ≈ 1,0 s',
      p95: '12 amostras · teórico ≈ 1,9 s',
    });
    expect(
      deliveryContexts({ intervalMs: undefined, count: 1, layout: 'page', mode: 'events' }),
    ).toEqual({ p50: '1 amostra', p95: '1 amostra' });
  });

  it('picks the worse of two API states', () => {
    const ok = ticketsApiStatus('open');
    const bad = ticketsApiStatus('retry_wait');
    const wait = ticketsApiStatus('connecting');
    expect(worstApiStatus(ok, bad)).toBe(bad);
    expect(worstApiStatus(bad, ok)).toBe(bad);
    expect(worstApiStatus(ok, wait)).toBe(wait);
    expect(worstApiStatus(ok, ok)).toBe(ok);
  });

  it('labels every connection state', () => {
    for (const label of Object.values(CONNECTION_LABELS)) expect(label.length).toBeGreaterThan(3);
  });

  it('maps the feed state to the API state of the shell', () => {
    expect(ticketsApiStatus('open').level).toBe('ok');
    expect(ticketsApiStatus('polling').level).toBe('ok');
    expect(ticketsApiStatus('reconnecting').level).toBe('attention');
    expect(ticketsApiStatus('retry_wait').level).toBe('critical');
    expect(ticketsApiStatus('loading_snapshot').level).toBe('unknown');
    expect(ticketsApiStatus('connecting').label).toBe('Conectando à API');
  });

  it('describes new and newer rows only', () => {
    const a = makeTicket({ id: 'a', version: 1 });
    const b = makeTicket({ id: 'b', version: 1, title: 'Falha no login' });
    expect(describeChanges([a], new Map([['a', 1]]))).toBeNull();
    expect(describeChanges([b, a], new Map([['a', 1]]))).toEqual({
      message: 'Ticket novo ou atualizado: Falha no login',
      ids: ['b'],
    });
    expect(describeChanges([b, a], new Map())?.message).toBe('2 tickets novos ou atualizados');
    const newer = makeTicket({ id: 'a', version: 2 });
    expect(describeChanges([newer], new Map([['a', 1]]))?.ids).toEqual(['a']);
  });

  it('formats a time, and keeps an unparseable one as written', () => {
    expect(formatTime('2026-11-29T12:00:00.000Z')).toMatch(/\d\d:\d\d:\d\d/);
    expect(formatTime('ontem')).toBe('ontem');
  });
});
