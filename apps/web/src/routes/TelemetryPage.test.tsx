/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TelemetryPage.test.tsx
 * @description Page smoke test with the real /metrics fixture served by a simulated fetch: banner, tiles, charts, controls.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import metricsText from '../test/fixtures/metrics.txt?raw';
import { TelemetryPage } from './TelemetryPage';

const TILE_IDS = [
  'http-rps',
  'db-reads',
  'db-writes',
  'events-published',
  'events-received',
  'http-p95',
  'db-p95',
  'sse-lag-p95',
  'error-rate',
  'sse-clients',
  'replay-fill',
  'cpu',
  'memory',
  'pool-waiting',
];

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

let failing = false;

beforeEach(() => {
  vi.useFakeTimers();
  failing = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      failing
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(new Response(metricsText, { status: 200 })),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TelemetryPage', () => {
  it('starts as "Sem dados" and becomes Operacional with the first scrapes', async () => {
    render(<TelemetryPage />);
    expect(screen.getByTestId('telemetry-page')).toBeTruthy();
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('no-data');
    await flush();
    await flush(2000);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('ok');
    expect(screen.getByTestId('telemetry-freshness').textContent).toContain('Última coleta há');
  });

  it('shows every tile with a value or "sem dados", never an invented zero', async () => {
    render(<TelemetryPage />);
    await flush();
    await flush(2000);
    for (const id of TILE_IDS) {
      const text = screen.getByTestId(`stat-${id}-value`).textContent ?? '';
      expect(text, id).not.toBe('');
    }
    // an idle fixture has no latency observations in the window: that is "sem dados", not 0 ms
    expect(screen.getByTestId('stat-http-p95-value').textContent).toBe('sem dados');
    expect(screen.getByTestId('stat-sse-clients-value').textContent).toBe('1 conexões');
    expect(screen.getByTestId('stat-memory-value').textContent).toBe('53,4 MiB');
    expect(screen.getByTestId('stat-pool-waiting-value').textContent).toBe('0 esperando');
    const withValue = TILE_IDS.filter(
      (id) => screen.getByTestId(`stat-${id}-value`).textContent !== 'sem dados',
    );
    expect(withValue.length).toBeGreaterThanOrEqual(10);
  });

  it('renders the charts with SVG and the table toggle of each one', async () => {
    render(<TelemetryPage />);
    await flush();
    await flush(2000);
    for (const id of ['db', 'http', 'latency', 'events', 'saturation', 'cpu', 'memory']) {
      expect(screen.getByTestId(`chart-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`chart-${id}-table-toggle`)).toBeTruthy();
    }
    expect(screen.getByTestId('chart-db-svg')).toBeTruthy();
    // no latency observed: the distribution says so
    expect(screen.getByTestId('chart-latency-dist-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chart-db-table-toggle'));
    expect(screen.getByTestId('chart-db-table')).toBeTruthy();
  });

  it('changes the time window and pauses and resumes the collection', async () => {
    render(<TelemetryPage />);
    await flush();
    const calls = (): number => vi.mocked(fetch).mock.calls.length;
    expect(screen.getByTestId('range-5m').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('range-1m'));
    expect(screen.getByTestId('range-1m').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('range-15m'));
    expect(screen.getByTestId('range-15m').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('telemetry-pause'));
    const before = calls();
    await flush(10_000);
    expect(calls()).toBe(before);
    expect(screen.getByTestId('telemetry-freshness').textContent).toBe('Coleta pausada');
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('ok');
    fireEvent.click(screen.getByTestId('telemetry-pause'));
    await flush();
    expect(calls()).toBeGreaterThan(before);
  });

  it('turns to "Sem dados" with a visible failure when the API stops answering', async () => {
    render(<TelemetryPage />);
    await flush();
    await flush(2000);
    failing = true;
    await flush(2000);
    await flush(8000);
    const banner = screen.getByTestId('health-banner');
    expect(banner.getAttribute('data-state')).toBe('no-data');
    expect(screen.getByTestId('telemetry-freshness').textContent).toContain('falha na coleta');
    failing = false;
    await flush(30_000);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('ok');
  });
});
