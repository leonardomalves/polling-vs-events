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
import metricsText from '../../test/fixtures/metrics.txt?raw';
import { SessionHarness } from '../../test/session';
import { TelemetryPage } from './TelemetryPage';

const TILE_IDS = [
  'db-reads',
  'http-rps',
  'sse-lag-p95',
  'error-rate',
  'sse-clients',
  'fanout',
  'cpu',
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
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
    expect(screen.getByTestId('telemetry-page')).toBeTruthy();
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('no-data');
    await flush();
    await flush(2000);
    expect(screen.getByTestId('health-banner').getAttribute('data-state')).toBe('ok');
    expect(screen.getByTestId('telemetry-freshness').textContent).toContain('Última coleta há');
  });

  it('reads in order: header, attention strip, seven KPIs, event flow, charts and details', async () => {
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
    await flush();
    await flush(2000);
    const page = screen.getByTestId('telemetry-page');
    const order = [
      screen.getByRole('heading', { level: 1 }),
      screen.getByTestId('attention-strip'),
      screen.getByTestId('telemetry-kpis'),
      screen.getByTestId('event-flow'),
      screen.getByTestId('chart-db'),
      screen.getByTestId('details-panel'),
    ];
    for (let i = 1; i < order.length; i++) {
      const before = order[i - 1] as HTMLElement;
      const after = order[i] as HTMLElement;
      expect(
        before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
        `${i}`,
      ).toBeTruthy();
    }
    expect(page.querySelectorAll('[data-testid^="stat-"][data-testid$="-value"]')).toHaveLength(7);
    expect(screen.getByTestId('telemetry-interval').textContent).toContain('GET /metrics');
  });

  it('shows the seven KPIs with a value or "sem dados", never an invented zero', async () => {
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
    await flush();
    await flush(2000);
    for (const id of TILE_IDS) {
      const text = screen.getByTestId(`stat-${id}-value`).textContent ?? '';
      expect(text, id).not.toBe('');
    }
    // an idle fixture has no latency observations in the window: that is "sem dados", not 0 ms
    expect(screen.getByTestId('stat-sse-lag-p95-value').textContent).toBe('sem dados');
    expect(screen.getByTestId('stat-sse-lag-p95').textContent).toContain('sem eventos');
    expect(screen.getByTestId('stat-sse-clients-value').textContent).toBe('1 conexões');
    expect(screen.getByTestId('stat-db-reads-value').textContent).toBe('0,0 q/s · 10 s');
    // the removed ones are gone: no event loop delay, no coverage floor scoreboard
    expect(screen.queryByTestId('stat-event-loop')).toBeNull();
    expect(screen.queryByTestId('stat-replay-floor')).toBeNull();
  });

  it('draws the four charts of the grid and the table toggle of each one', async () => {
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
    await flush();
    await flush(2000);
    for (const id of ['db', 'http', 'latency', 'cpu']) {
      expect(screen.getByTestId(`chart-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`chart-${id}-table-toggle`)).toBeTruthy();
    }
    expect(screen.getByTestId('chart-db-svg')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chart-db-table-toggle'));
    expect(screen.getByTestId('chart-db-table')).toBeTruthy();
    // the grid charts are not the ones of the tabs
    expect(screen.queryByTestId('chart-events')).toBeNull();
  });

  it('puts the secondary charts in tabs that open on demand and by keyboard', async () => {
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
    await flush();
    await flush(2000);
    // latency is the first tab: no latency observed, the distribution says so
    expect(screen.getByTestId('chart-latency-dist-empty')).toBeTruthy();
    expect(screen.getByTestId('detail-http-p95').textContent).toBe('sem dados');
    fireEvent.click(screen.getByTestId('details-errors'));
    expect(screen.getByTestId('chart-http-errors')).toBeTruthy();
    expect(screen.queryByTestId('chart-latency-dist')).toBeNull();
    fireEvent.click(screen.getByTestId('details-saturation'));
    expect(screen.getByTestId('chart-saturation')).toBeTruthy();
    expect(screen.queryByTestId('chart-memory')).toBeNull();
    expect(screen.getByTestId('detail-memory').textContent).toContain('MiB');
    expect(screen.getByTestId('detail-replay-fill').textContent).toContain('de');
    fireEvent.keyDown(screen.getByRole('tablist', { name: 'Detalhes da telemetria' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByTestId('chart-events')).toBeTruthy();
    expect(screen.getByTestId('detail-replay-slo')).toBeTruthy();
  });

  it('changes the time window and pauses and resumes the collection', async () => {
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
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
    render(
      <SessionHarness>
        <TelemetryPage />
      </SessionHarness>,
    );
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
