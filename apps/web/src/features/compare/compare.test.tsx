/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        compare.test.tsx
 * @description Compare page: both transports side by side, one POST for both, fixed benchmark card, counters and history of accumulated requests.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebConfig } from '../../domain/config';
import { SessionHarness } from '../../test/session';
import { FakeEventSource, eventFor, makeTicket, page } from '../../test/helpers';
import { BenchmarkCard } from './BenchmarkCard';
import { ComparePage } from './ComparePage';
import { appendSample, HISTORY_LENGTH } from './useCounterHistory';
import reference from './benchmark-reference.json';

const CONFIG: WebConfig = {
  apiBaseUrl: 'http://api.test',
  pollingIntervalMs: 1000,
  telemetryIntervalMs: 2000,
  eventsResyncSeconds: 0,
  resetJitterMs: 0,
  snapshotLimit: 100,
};

let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
const offline: typeof fetch = () => Promise.reject(new Error('telemetry is not under test here'));

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
  fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    if (init?.method === 'POST') {
      return Promise.resolve(
        new Response(JSON.stringify(makeTicket({ id: 'new', changeSeq: 11, title: 'Novo' })), {
          status: 201,
        }),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify(
          url.includes('since=')
            ? page([], 10)
            : page([makeTicket({ id: 'a', changeSeq: 10, title: 'Primeiro ticket' })]),
        ),
        { status: 200 },
      ),
    );
  });
});

afterEach(() => vi.useRealTimers());

const options = () => ({
  config: CONFIG,
  fetchFn,
  createEventSource: (url: string) => new FakeEventSource(url),
});

describe('ComparePage', () => {
  it('shows the two panels side by side, each with its own transport and counter', async () => {
    render(
      <SessionHarness options={{ telemetryFetchFn: offline }}>
        <ComparePage options={options()} />
      </SessionHarness>,
    );
    await flush();
    act(() => FakeEventSource.last.open());
    const polling = within(screen.getByTestId('panel-polling'));
    const events = within(screen.getByTestId('panel-events'));
    expect(polling.getByTestId('mode-badge').textContent).toBe('A · POLLING');
    expect(events.getByTestId('mode-badge').textContent).toBe('B · EVENTOS');
    expect(polling.getByTestId('connection-status').getAttribute('data-state')).toBe('polling');
    expect(events.getByTestId('connection-status').getAttribute('data-state')).toBe('open');
    expect(polling.getAllByTestId('ticket-row')).toHaveLength(1);
    expect(events.getAllByTestId('ticket-row')).toHaveLength(1);
    await flush(1000);
    await flush(1000);
    // polling keeps asking; events stays quiet after its snapshot and the stream
    expect(Number(polling.getByTestId('request-count').textContent)).toBeGreaterThanOrEqual(3);
    expect(events.getByTestId('request-count').textContent).toBe('2');
    expect(polling.getByTestId('stat-requests')).toBeTruthy();
    expect(events.getByTestId('stat-requests-value').textContent).toBe('2 req/min');
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('creates one ticket with a single POST and counts it in neither panel', async () => {
    render(
      <SessionHarness options={{ telemetryFetchFn: offline }}>
        <ComparePage options={options()} />
      </SessionHarness>,
    );
    await flush();
    act(() => FakeEventSource.last.open());
    const events = within(screen.getByTestId('panel-events'));
    const before = events.getByTestId('request-count').textContent;
    const button = screen.getByTestId('new-ticket-button');
    expect(button.textContent).toBe('Criar ticket nos dois');
    fireEvent.click(button);
    await flush();
    const posts = fetchFn.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(events.getByTestId('request-count').textContent).toBe(before);
    // the event arrives on the stream and the row appears in the events panel by its own mechanism
    act(() => {
      FakeEventSource.last.emit(
        'ticket',
        eventFor(makeTicket({ id: 'new', changeSeq: 11, title: 'Novo' })),
      );
    });
    expect(events.getAllByTestId('ticket-row')).toHaveLength(2);
  });

  it('keeps a fixed note about the doubled load and the official measurement', async () => {
    render(
      <SessionHarness options={{ telemetryFetchFn: offline }}>
        <ComparePage options={options()} />
      </SessionHarness>,
    );
    await flush();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Polling × Eventos');
    expect(document.body.textContent).toContain('a medição oficial é o make bench');
    expect(screen.getByTestId('benchmark-reference').textContent).toContain('dobra a carga');
  });

  it('charts the accumulated requests of both panels on one axis', async () => {
    render(
      <SessionHarness options={{ telemetryFetchFn: offline }}>
        <ComparePage options={options()} />
      </SessionHarness>,
    );
    await flush();
    await flush(3000);
    expect(screen.getByTestId('chart-compare-requests')).toBeTruthy();
    expect(screen.getByTestId('chart-compare-requests-legend-polling')).toBeTruthy();
    expect(screen.getByTestId('chart-compare-requests-legend-events')).toBeTruthy();
    expect(screen.getByTestId('chart-compare-requests-svg')).toBeTruthy();
  });

  it('has no inline style attribute (CSP)', async () => {
    const { container } = render(
      <SessionHarness options={{ telemetryFetchFn: offline }}>
        <ComparePage options={options()} />
      </SessionHarness>,
    );
    await flush();
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('BenchmarkCard', () => {
  it('shows the numbers of results/example-report.json with date, parameters, hardware and the link', () => {
    render(<BenchmarkCard />);
    expect(screen.getByTestId('benchmark-queries-polling').textContent).toBe('520,6');
    expect(screen.getByTestId('benchmark-queries-events').textContent).toBe('20,5');
    expect(screen.getByTestId('benchmark-reduction').textContent).toContain('96,1 %');
    expect(screen.getByTestId('benchmark-date').textContent).toContain('30/11/2026');
    expect(screen.getByTestId('benchmark-date').textContent).toContain(
      reference.gitSha.slice(0, 7),
    );
    expect(screen.getByTestId('benchmark-params').textContent).toContain('1.000 clientes');
    expect(screen.getByTestId('benchmark-hardware').textContent).toContain('i7-10700F');
    const link = screen.getByTestId('benchmark-report-link');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.textContent).toContain('results/example-report.md');
    expect(screen.getByText('valores fixos do relatório, não são ao vivo')).toBeTruthy();
  });

  it('is a table with named columns and rows', () => {
    render(<BenchmarkCard />);
    const table = screen.getByTestId('benchmark-table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Métrica', 'Polling', 'Eventos']);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(5);
  });
});

describe('appendSample', () => {
  it('appends one sample per series and keeps the newest ones', () => {
    let history = { times: [] as number[], polling: [] as number[], events: [] as number[] };
    for (let i = 0; i < HISTORY_LENGTH + 5; i++) {
      history = appendSample(history, { t: i, polling: i * 2, events: 1 });
    }
    expect(history.times).toHaveLength(HISTORY_LENGTH);
    expect(history.times[0]).toBe(5);
    expect(history.polling.at(-1)).toBe((HISTORY_LENGTH + 4) * 2);
    expect(history.events.every((v) => v === 1)).toBe(true);
    expect(
      appendSample({ times: [], polling: [], events: [] }, { t: 1, polling: 2, events: 3 }, 1),
    ).toEqual({
      times: [1],
      polling: [2],
      events: [3],
    });
  });
});
