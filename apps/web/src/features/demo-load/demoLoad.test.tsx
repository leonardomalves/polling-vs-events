/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        demoLoad.test.tsx
 * @description Demo load control and hook (US-008): explicit start, real writes as UTF-8 JSON, progress, summary, stop on errors, hidden tab and unmount, disabled while the API is not healthy, polite announcements only at start, end and error.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReportApiStatus, type ApiLevel } from '../../lib/apiStatus';
import { SessionHarness } from '../../test/session';
import { DemoLoadControl } from './DemoLoadControl';

function Reporter({ level, label }: { level: ApiLevel; label: string }) {
  useReportApiStatus(level, label);
  return null;
}

let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>;
let status = 201;

function mount(level: ApiLevel = 'ok', label = 'API respondendo') {
  return render(
    <SessionHarness options={{ fetchFn, telemetryFetchFn: () => Promise.reject(new Error('off')) }}>
      <Reporter level={level} label={label} />
      <DemoLoadControl />
    </SessionHarness>,
  );
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

let ids = 0;
beforeEach(() => {
  vi.useFakeTimers();
  status = 201;
  ids = 0;
  fetchFn = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ id: `t-${++ids}` }), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

const start = () => fireEvent.click(screen.getByTestId('demo-load-start'));

describe('DemoLoadControl', () => {
  it('never starts by itself and offers the three intensities, Normal by default', async () => {
    mount();
    await flush(5000);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(screen.getByTestId('demo-load-rate-leve').textContent).toBe('Leve 2/s');
    expect(screen.getByTestId('demo-load-rate-normal').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('demo-load-rate-alta').textContent).toBe('Alta 15/s');
    expect(screen.getByTestId('demo-load-rate-custom').textContent).toBe('Personalizado');
    fireEvent.click(screen.getByTestId('demo-load-rate-leve'));
    expect(screen.getByTestId('demo-load-rate-leve').getAttribute('aria-pressed')).toBe('true');
  });

  it('writes real tickets as UTF-8 JSON, shows the progress and stops on request with a summary', async () => {
    mount();
    start();
    await flush(2000);
    expect(screen.getByTestId('demo-load-progress').textContent).toContain('s');
    expect(screen.queryByTestId('demo-load-start')).toBeNull();
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(String(url)).toMatch(/\/tickets$/);
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    expect(JSON.parse(String(init?.body)).title).toBe('Carga de demonstração 1');
    // the 70/30 mix includes PATCH on tickets of this run
    await flush(6000);
    const methods = fetchFn.mock.calls.map((c) => c[1]?.method);
    expect(methods).toContain('PATCH');
    const patch = fetchFn.mock.calls.find((c) => c[1]?.method === 'PATCH');
    expect(String(patch?.[0])).toMatch(/\/tickets\/t-\d+$/);
    const sent = fetchFn.mock.calls.length;
    expect(sent).toBeLessThanOrEqual(5 * 8 + 1);

    fireEvent.click(screen.getByTestId('demo-load-stop'));
    expect(screen.getByTestId('demo-load-summary').textContent).toContain(
      `${sent} enviadas · 0 descartadas · 0 com erro`,
    );
    await flush(5000);
    expect(fetchFn.mock.calls.length).toBe(sent);
    // the summary goes away after a few seconds
    await flush(9000);
    expect(screen.queryByTestId('demo-load-summary')).toBeNull();
  });

  it('runs for 60 s and stops by itself', async () => {
    mount();
    start();
    await flush(61_000);
    expect(screen.queryByTestId('demo-load-progress')).toBeNull();
    expect(screen.getByTestId('demo-load-summary').getAttribute('title')).toContain(
      'Carga concluída',
    );
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(5 * 60 + 1);
  });

  it('three consecutive server errors stop the run and say why', async () => {
    status = 503;
    mount();
    start();
    await flush(3000);
    expect(screen.queryByTestId('demo-load-progress')).toBeNull();
    expect(screen.getByTestId('demo-load-summary').textContent).toContain('3 erros seguidos');
    expect(screen.getByTestId('demo-load-summary').textContent).toContain('com erro');
  });

  it('a 4xx answer is not a server failure and does not stop the run', async () => {
    status = 409;
    mount();
    start();
    await flush(3000);
    expect(screen.getByTestId('demo-load-progress')).toBeTruthy();
  });

  it('a network failure counts as an error', async () => {
    fetchFn.mockImplementation(() => Promise.reject(new Error('offline')));
    mount();
    start();
    await flush(3000);
    expect(screen.getByTestId('demo-load-summary').textContent).toContain('3 erros seguidos');
  });

  it('does not stop when the tab is hidden, and does not say anything extra about it', async () => {
    const { container } = mount();
    start();
    await flush(1000);
    const live = container.querySelector('[aria-live="polite"]') as HTMLElement;
    const announced = live.textContent;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush(3000);
    expect(screen.getByTestId('demo-load-progress')).toBeTruthy();
    expect(screen.queryByTestId('demo-load-summary')).toBeNull();
    const during = fetchFn.mock.calls.length;
    expect(during).toBeGreaterThan(5);
    expect(live.textContent).toBe(announced);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush(2000);
    expect(fetchFn.mock.calls.length).toBeGreaterThan(during);
    expect(live.textContent).toBe(announced);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
  });

  it('unmounting cancels everything: no request after it and no timer left', async () => {
    const { unmount } = mount();
    start();
    await flush(1000);
    const before = fetchFn.mock.calls.length;
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await flush(10_000);
    expect(fetchFn.mock.calls.length).toBe(before);
  });

  it('is disabled, with the reason in text, while the API is not healthy', async () => {
    mount('critical', 'API sem resposta');
    await flush();
    const button = screen.getByTestId('demo-load-start') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByTestId('demo-load').textContent).toContain('Indisponível: API sem resposta');
    fireEvent.click(button);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('announces politely only the start, the end and the error, never each write', async () => {
    const { container } = mount();
    const live = container.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(live.textContent).toBe('');
    start();
    await flush(100);
    const started = live.textContent;
    expect(started).toContain('Carga iniciada: 5 escritas por segundo');
    await flush(5000);
    expect(live.textContent).toBe(started);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    expect(live.textContent).toContain('Carga interrompida');
  });

  it('explains in the help that the tickets are real, where the limit lives and what the official benchmark is', () => {
    mount();
    const help = screen.getByTestId('demo-load-help').textContent ?? '';
    expect(help).toContain('tickets reais no laboratório local');
    expect(help).toContain('até 2.500 escritas por segundo');
    expect(help).toContain('make bench');
    expect(help).toContain('o navegador não garante essa taxa');
    expect(help).toContain('k6-compare');
    expect(help).toContain('100.000 escritas por execução');
    expect(help).toContain('não entram nos contadores');
    const info = screen.getByRole('button', { name: /Mais informações sobre a carga/ });
    expect(document.getElementById(info.getAttribute('aria-describedby') ?? '')).toBe(
      screen.getByTestId('demo-load-help'),
    );
  });

  it('the custom field only exists with Personalizado, starts at the last rate and is accessible', () => {
    mount();
    expect(screen.queryByTestId('demo-load-custom')).toBeNull();
    fireEvent.click(screen.getByTestId('demo-load-rate-alta'));
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    const input = screen.getByTestId('demo-load-custom') as HTMLInputElement;
    expect(input.value).toBe('15');
    expect(input.type).toBe('number');
    expect(input.min).toBe('1');
    expect(input.max).toBe('2500');
    expect(input.step).toBe('1');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(screen.getByLabelText('escritas/s')).toBe(input);
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'um inteiro de 1 a 2.500',
    );
    fireEvent.click(screen.getByTestId('demo-load-rate-leve'));
    expect(screen.queryByTestId('demo-load-custom')).toBeNull();
  });

  it('an invalid value disables Iniciar and says the range, without any announcement', () => {
    const { container } = mount();
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    const input = screen.getByTestId('demo-load-custom') as HTMLInputElement;
    const startButton = screen.getByTestId('demo-load-start') as HTMLButtonElement;
    expect(startButton.disabled).toBe(false);
    for (const bad of ['', '0', '2501', '2.5']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(startButton.disabled, bad).toBe(true);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByTestId('demo-load-error').textContent).toBe('Use um inteiro de 1 a 2.500');
      expect(input.getAttribute('aria-describedby')).toContain(
        screen.getByTestId('demo-load-error').id,
      );
    }
    fireEvent.click(startButton);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect((container.querySelector('[aria-live]') as HTMLElement).textContent).toBe('');
    fireEvent.change(input, { target: { value: '20' } });
    expect(startButton.disabled).toBe(false);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByTestId('demo-load-error')).toBeNull();
  });

  it('starts at the typed rate and stays under the ceiling', async () => {
    mount();
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    fireEvent.change(screen.getByTestId('demo-load-custom'), { target: { value: '20' } });
    start();
    expect(screen.getByTestId('demo-load').querySelector('[aria-live]')?.textContent).toContain(
      '20 escritas por segundo',
    );
    expect((screen.getByTestId('demo-load-custom') as HTMLInputElement).disabled).toBe(true);
    await flush(2000);
    expect(fetchFn.mock.calls.length).toBeGreaterThan(10);
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(20 * 2 + 1);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
  });

  it('accepts up to 2.500 and shows requested and effective rates while running, then in the summary', async () => {
    mount();
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    const input = screen.getByTestId('demo-load-custom') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2500' } });
    expect((screen.getByTestId('demo-load-start') as HTMLButtonElement).disabled).toBe(false);
    start();
    await flush(2500);
    expect(screen.getByTestId('demo-load-requested').textContent).toBe('2.500/s');
    expect(screen.getByTestId('demo-load-effective').textContent).toMatch(/\/s$/);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
    const summary = screen.getByTestId('demo-load-summary').textContent ?? '';
    expect(summary).toMatch(
      /^pedido 2\.500\/s · efetivo [\d.,]+\/s · [\d.]+ enviadas · [\d.]+ descartadas · 0 com erro$/,
    );
  });

  it('shows a discreet hint once, announced once, when the effective rate stays low', async () => {
    fetchFn.mockImplementation(() => new Promise<Response>(() => undefined)); // the API never answers
    const { container } = mount();
    fireEvent.click(screen.getByTestId('demo-load-rate-custom'));
    fireEvent.change(screen.getByTestId('demo-load-custom'), { target: { value: '1000' } });
    start();
    await flush(2000);
    expect(screen.queryByTestId('demo-load-hint')).toBeNull();
    await flush(4000);
    const hint = screen.getByTestId('demo-load-hint');
    expect(hint.textContent).toContain('no limite');
    expect(hint.textContent).toContain('k6-compare');
    const live = container.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live.textContent).toBe(
      'O navegador ou a API chegou ao limite; para taxas altas use o k6-compare.',
    );
    await flush(3000);
    expect(live.textContent).toContain('k6-compare');
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('demo-load-stop'));
  });

  it('has no inline style attribute (CSP)', async () => {
    const { container } = mount();
    start();
    await flush(500);
    expect(container.querySelector('[style]')).toBeNull();
  });
});
