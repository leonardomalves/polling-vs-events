/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        app.test.tsx
 * @description Routing and shell: redirect, lazy pages, navigation state, API indicator, theme switch and signature.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import metricsText from '../test/fixtures/metrics.txt?raw';
import { FakeEventSource, makeTicket, page } from '../test/helpers';
import { routes } from './router';

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...render(<RouterProvider router={router} />) };
}

beforeEach(() => {
  FakeEventSource.reset();
  document.documentElement.removeAttribute('data-theme');
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/metrics'))
        return Promise.resolve(new Response(metricsText, { status: 200 }));
      return Promise.resolve(
        new Response(JSON.stringify(page([makeTicket({ id: 'a', changeSeq: 3 })])), {
          status: 200,
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('app routes', () => {
  it('redirects / and unknown paths to /comparacao, loading the page on demand', async () => {
    const { router } = mount('/');
    expect(await screen.findByTestId('page-compare')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/comparacao');
    expect(screen.getByTestId('nav-comparacao').getAttribute('aria-current')).toBe('page');
  });

  it('sends an unknown path to /comparacao as well', async () => {
    const { router } = mount('/nada-aqui');
    expect(await screen.findByTestId('page-compare')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/comparacao');
  });

  it('lists the four pages in the reading order of the nav', async () => {
    mount('/comparacao');
    await screen.findByTestId('page-compare');
    const nav = screen.getByRole('navigation', { name: 'Modos do painel' });
    expect(Array.from(nav.querySelectorAll('a')).map((a) => a.textContent)).toEqual([
      'Comparação',
      'Polling',
      'Eventos',
      'Telemetria',
    ]);
  });

  it('opens /telemetry on demand', async () => {
    const { router } = mount('/telemetry');
    expect(await screen.findByTestId('telemetry-page')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/telemetry');
    expect(screen.getByTestId('nav-telemetry').getAttribute('aria-current')).toBe('page');
  });

  it('opens /polling and /events with the same page component and their own mode', async () => {
    mount('/polling');
    expect(await screen.findByTestId('page-polling')).toBeTruthy();
    expect(screen.getByTestId('nav-polling').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('nav-events').hasAttribute('aria-current')).toBe(false);
    fireEvent.click(screen.getByTestId('nav-events'));
    expect(await screen.findByTestId('page-events')).toBeTruthy();
    expect(screen.queryByTestId('page-polling')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Modo B · Eventos');
    // the counter starts again for the new page
    expect(screen.getByTestId('request-count-poll').textContent).toBe('0');
  });

  it('reports the API state of the active page in the shell', async () => {
    mount('/polling');
    await screen.findByTestId('page-polling');
    const indicator = await screen.findByText('API respondendo');
    expect(indicator.closest('[data-testid="api-status"]')?.getAttribute('data-level')).toBe('ok');
  });
});

describe('shell', () => {
  it('has the skip link, the navigation landmark and the discreet signature', async () => {
    mount('/telemetry');
    await screen.findByTestId('telemetry-page');
    expect(screen.getByRole('link', { name: 'Ir para o conteúdo' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Modos do painel' })).toBeTruthy();
    expect(screen.getByTestId('signature').textContent).toBe('um sistema KREV');
  });

  it('switches the theme and remembers the choice', async () => {
    mount('/telemetry');
    await screen.findByTestId('telemetry-page');
    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('pve-theme')).toBe('dark');
  });
});
