/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        session.test.tsx
 * @description Tests of the session state across route changes: the telemetry history, its preferences and the demo load survive a route change, one run at a time, stoppable from the header on every route.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import metricsText from '../test/fixtures/metrics.txt?raw';
import { FakeEventSource, makeTicket, page } from '../test/helpers';
import { INDICATOR_END_MS, SUMMARY_MS } from '../domain/telemetryPrefs';
import { routes } from './router';

// the pages are loaded on demand; load them once with real timers so the fake clock can drive the rest
beforeAll(async () => {
  await Promise.all([
    import('../features/compare/ComparePage'),
    import('../features/telemetry/TelemetryPage'),
    import('../features/tickets/TicketsPage'),
  ]);
});

let ids = 0;
let writes = 0;
let metricsCalls = 0;

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...render(<RouterProvider router={router} />) };
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function go(testId: string): Promise<void> {
  fireEvent.click(screen.getByTestId(testId));
  await flush(50);
}

async function startLoad(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId('demo-load-start'));
  });
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** /comparacao is "healthy" (so the control is enabled) once the stream of its events panel is open. */
async function openStream(): Promise<void> {
  await flush(100);
  act(() => FakeEventSource.last.open());
  await flush(50);
}

const points = (): number => Number(screen.getByTestId('telemetry-page').dataset['points']);

beforeEach(() => {
  vi.useFakeTimers();
  ids = 0;
  writes = 0;
  metricsCalls = 0;
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/metrics')) {
        metricsCalls += 1;
        return Promise.resolve(new Response(metricsText, { status: 200 }));
      }
      if (init?.method === 'POST' || init?.method === 'PATCH') {
        writes += 1;
        return Promise.resolve(new Response(JSON.stringify({ id: `t-${++ids}` }), { status: 201 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify(page([makeTicket({ id: 'a', changeSeq: 3 })])), {
          status: 200,
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('session: telemetry across routes', () => {
  it('collects from the first render of the shell, on any route', async () => {
    mount('/polling');
    await flush(100);
    await flush(2000);
    expect(metricsCalls).toBeGreaterThanOrEqual(2);
    await go('nav-telemetry');
    // the history was already there when the page opened
    expect(points()).toBeGreaterThanOrEqual(2);
  });

  it('keeps the history, only growing, when the user leaves /telemetry and comes back', async () => {
    mount('/telemetry');
    await flush(100);
    await flush(6000);
    const before = points();
    expect(before).toBeGreaterThanOrEqual(3);
    for (const route of ['nav-comparacao', 'nav-polling', 'nav-events']) {
      await go(route);
      await flush(2000);
    }
    await go('nav-telemetry');
    expect(points()).toBeGreaterThan(before);
    await flush(4000);
    expect(points()).toBeGreaterThan(before + 1);
  });

  it('keeps one collection: the page does not start its own', async () => {
    mount('/telemetry');
    await flush(100);
    const calls = metricsCalls;
    await go('nav-comparacao');
    await go('nav-telemetry');
    await go('nav-comparacao');
    await go('nav-telemetry');
    // four route changes, no extra scrape (the next one is still the scheduled one)
    expect(metricsCalls).toBe(calls);
  });

  it('keeps the window, the axis, the pause and the open details tab', async () => {
    mount('/telemetry');
    await flush(100);
    await flush(2000);
    fireEvent.click(screen.getByTestId('range-1m'));
    fireEvent.click(screen.getByTestId('axis-absolute'));
    fireEvent.click(screen.getByTestId('details-saturation'));
    fireEvent.click(screen.getByTestId('telemetry-pause'));
    const frozen = metricsCalls;
    await go('nav-polling');
    await flush(10_000);
    expect(metricsCalls).toBe(frozen); // the pause is a choice of the user and holds on other routes
    await go('nav-telemetry');
    expect(screen.getByTestId('range-1m').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('range-5m').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('axis-absolute').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('details-saturation').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('telemetry-pause').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('chart-saturation')).toBeTruthy();
    // resuming works from where the session was
    fireEvent.click(screen.getByTestId('telemetry-pause'));
    await flush(100);
    expect(metricsCalls).toBeGreaterThan(frozen);
  });

  it('switching the details tabs neither loses nor recomputes the data', async () => {
    mount('/telemetry');
    await flush(100);
    await flush(4000);
    const n = points();
    const calls = metricsCalls;
    for (const tab of ['errors', 'saturation', 'events', 'latency', 'errors']) {
      fireEvent.click(screen.getByTestId(`details-${tab}`));
      expect(points(), tab).toBe(n);
      expect(metricsCalls, tab).toBe(calls);
      expect(screen.getByTestId(`details-${tab}`).getAttribute('aria-selected')).toBe('true');
    }
    expect(screen.getByTestId('chart-http-errors')).toBeTruthy();
  });

  it('keeps collecting with the tab hidden and scrapes at once when it shows again', async () => {
    mount('/telemetry');
    await flush(100);
    setVisibility('hidden');
    const before = points();
    await flush(10_000);
    expect(points()).toBeGreaterThan(before + 2);
    const calls = metricsCalls;
    setVisibility('visible');
    await flush(10);
    expect(metricsCalls).toBe(calls + 1);
  });
});

describe('session: the demo load across routes', () => {
  it('survives a route change, with the indicator on every route and the control showing the same run', async () => {
    mount('/telemetry');
    await flush(100);
    await flush(2000);
    await startLoad();
    await flush(2000);
    expect(screen.getByTestId('load-indicator').getAttribute('data-running')).toBe('true');

    for (const route of ['nav-comparacao', 'nav-polling', 'nav-events', 'nav-telemetry']) {
      await go(route);
      const indicator = screen.getByTestId('load-indicator');
      expect(indicator.textContent).toContain('Carga em andamento');
      expect(indicator.textContent).toContain('pedido 5,0/s');
      expect(indicator.textContent).toMatch(/\d+ s restantes/);
      expect(screen.getByTestId('load-indicator-stop').textContent).toBe('Parar');
      await flush(1000);
    }
    // back on /telemetry the run is the same one: still going, with the Parar of the control
    expect(screen.getByTestId('demo-load').getAttribute('data-running')).toBe('true');
    expect(screen.getByTestId('demo-load-stop')).toBeTruthy();
    expect(screen.queryByTestId('demo-load-start')).toBeNull();
    const sent = writes;
    await flush(3000);
    expect(writes).toBeGreaterThan(sent);
  });

  it('is one execution shared with /comparacao, and a second one cannot be started', async () => {
    mount('/telemetry');
    await flush(100);
    await startLoad();
    await flush(1000);
    await go('nav-comparacao');
    expect(screen.getByTestId('demo-load').getAttribute('data-running')).toBe('true');
    expect(screen.queryByTestId('demo-load-start')).toBeNull();
    expect(screen.getByTestId('demo-load-requested').textContent).toBe('5,0/s');
    // the rate stays that of the single run: 1 s more is about 5 more writes, not 10
    const before = writes;
    await flush(1000);
    expect(writes - before).toBeLessThanOrEqual(6);
    expect(screen.getAllByTestId('demo-load-stop')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    await flush(50);
    const stopped = writes;
    await flush(3000);
    expect(writes).toBe(stopped);
  });

  it('can be stopped from the header on a page that has no control, and says how it ended', async () => {
    mount('/telemetry');
    await flush(100);
    await startLoad();
    await flush(1500);
    await go('nav-polling');
    expect(screen.queryByTestId('demo-load')).toBeNull();
    fireEvent.click(screen.getByTestId('load-indicator-stop'));
    await flush(50);
    const stopped = writes;
    expect(screen.getByTestId('load-indicator').getAttribute('data-running')).toBe('false');
    expect(screen.getByTestId('load-indicator').textContent).toContain('Carga interrompida');
    expect(screen.getByTestId('load-indicator').textContent).toContain('enviadas');
    expect(screen.queryByTestId('load-indicator-stop')).toBeNull();
    // without a control on the page, the header announces the end (once)
    expect(screen.getByTestId('load-indicator-live').textContent).toContain('Carga interrompida');
    await flush(3000);
    expect(writes).toBe(stopped);
    // the header drops the outcome after a few seconds; the control keeps its summary longer
    await flush(INDICATOR_END_MS);
    expect(screen.queryByTestId('load-indicator')).toBeNull();
    await go('nav-comparacao');
    await openStream();
    expect(screen.getByTestId('demo-load-summary').textContent).toContain('enviadas');
    await flush(SUMMARY_MS);
    expect(screen.queryByTestId('demo-load-summary')).toBeNull();
  });

  it('shows the summary where the control is and hides the header outcome after a few seconds', async () => {
    mount('/comparacao');
    await openStream();
    await startLoad();
    await flush(1500);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    await flush(50);
    expect(screen.getByTestId('demo-load-summary')).toBeTruthy();
    expect(screen.getByTestId('load-indicator').textContent).toContain('Carga interrompida');
    await flush(INDICATOR_END_MS);
    expect(screen.queryByTestId('load-indicator')).toBeNull();
    expect(screen.getByTestId('demo-load-summary')).toBeTruthy();
  });

  it('runs to its end on another route (the 60 s) and finishes by itself', async () => {
    mount('/telemetry');
    await flush(100);
    await startLoad();
    await go('nav-events');
    await flush(61_000);
    expect(screen.getByTestId('load-indicator').textContent).toContain('Carga concluída');
    expect(writes).toBeLessThanOrEqual(5 * 60 + 1);
    expect(writes).toBeGreaterThan(5 * 50);
  });

  it('does not announce again when a page mounts in the middle of a run', async () => {
    mount('/telemetry');
    await flush(100);
    await startLoad();
    await flush(500);
    const live = (): HTMLElement =>
      screen.getByTestId('demo-load').querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live().textContent).toContain('Carga iniciada');
    await go('nav-polling');
    expect(screen.getByTestId('load-indicator-live').textContent).toBe('');
    await go('nav-comparacao');
    await openStream();
    expect(live().textContent).toBe(''); // the new control says nothing about a run already going
    expect(screen.getByTestId('load-indicator-live').textContent).toBe('');
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    await flush(50);
    expect(live().textContent).toContain('Carga interrompida');
    expect(screen.getByTestId('load-indicator-live').textContent).toBe('');
  });

  it('keeps writing with the tab hidden, and the indicator is not a live region', async () => {
    mount('/telemetry');
    await flush(100);
    await startLoad();
    await flush(1000);
    setVisibility('hidden');
    const before = writes;
    await flush(4000);
    expect(writes).toBeGreaterThan(before + 10);
    const indicator = screen.getByTestId('load-indicator');
    expect(indicator.closest('[aria-live]')).toBeNull();
    expect(indicator.querySelector('[aria-live]')).toBeNull();
    fireEvent.click(screen.getByTestId('demo-load-stop'));
  });

  it('has no inline style attribute anywhere in the shell while a load runs (CSP)', async () => {
    const { container } = mount('/polling');
    await flush(100);
    await go('nav-telemetry');
    await startLoad();
    await go('nav-polling');
    expect(container.querySelector('[style]')).toBeNull();
    fireEvent.click(screen.getByTestId('load-indicator-stop'));
  });
});

describe('session: the load control keeps the choice of the user', () => {
  it('shows the intensity of the run in progress (custom 20/s), disabled, when coming back to a control', async () => {
    mount('/telemetry');
    await flush(100);
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    fireEvent.change(screen.getByTestId('demo-load-custom'), { target: { value: '20' } });
    await startLoad();
    await flush(500);
    await go('nav-polling');
    await go('nav-comparacao');
    await openStream();
    expect(screen.getByTestId('demo-load-rate-custom').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('demo-load-rate-normal').getAttribute('aria-pressed')).toBe('false');
    const input = screen.getByTestId('demo-load-custom') as HTMLInputElement;
    expect(input.value).toBe('20');
    expect(input.disabled).toBe(true);
    // the selector does not change while it runs
    fireEvent.click(screen.getByTestId('demo-load-rate-leve'));
    expect(screen.getByTestId('demo-load-rate-custom').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    await flush(50);
    expect(screen.getByTestId('demo-load-rate-custom').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('demo-load-custom') as HTMLInputElement).value).toBe('20');
    expect((screen.getByTestId('demo-load-custom') as HTMLInputElement).disabled).toBe(false);
  });

  it('outside a run, the last choice survives a route change; only the last valid custom value is kept', async () => {
    mount('/telemetry');
    await flush(100);
    fireEvent.click(screen.getByTestId('demo-load-rate-alta'));
    await go('nav-polling');
    await go('nav-telemetry');
    expect(screen.getByTestId('demo-load-rate-alta').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    expect((screen.getByTestId('demo-load-custom') as HTMLInputElement).value).toBe('15');
    fireEvent.change(screen.getByTestId('demo-load-custom'), { target: { value: '40' } });
    fireEvent.change(screen.getByTestId('demo-load-custom'), { target: { value: '99999' } }); // invalid, in editing
    await go('nav-polling');
    await go('nav-telemetry');
    expect(screen.getByTestId('demo-load-rate-custom').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('demo-load-custom') as HTMLInputElement).value).toBe('40');
  });
});
