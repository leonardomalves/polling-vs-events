/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        components.test.tsx
 * @description Component checks: HTML in titles is rendered escaped (ST-002), live announcements, counter and demo button.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createRequestCounter } from '../lib/requestCounter';
import { fakeApi, makeTicket } from '../test/helpers';
import { ConnectionStatus } from './ConnectionStatus';
import { ModeBadge } from './ModeBadge';
import { NewTicketButton } from './NewTicketButton';
import { RequestCounter } from './RequestCounter';
import { MAX_VISIBLE_ROWS, TicketTable } from './TicketTable';

describe('TicketTable', () => {
  it('ST-002: renders a title with HTML and script as text, never as markup', () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    const { container } = render(
      <TicketTable tickets={[makeTicket({ id: 'a', title: evil })]} loaded />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByTestId('ticket-row').textContent).toContain(evil);
  });

  it('announces a new ticket after the baseline, but not the first load', () => {
    const a = makeTicket({ id: 'a', changeSeq: 1 });
    const { rerender } = render(<TicketTable tickets={[a]} loaded />);
    expect(screen.getByTestId('live-announcement').textContent).toBe('');
    const b = makeTicket({ id: 'b', changeSeq: 2, title: 'Falha no login' });
    rerender(<TicketTable tickets={[b, a]} loaded />);
    expect(screen.getByTestId('live-announcement').textContent).toBe(
      'Ticket novo ou atualizado: Falha no login',
    );
    expect(screen.getAllByTestId('ticket-row')).toHaveLength(2);
    expect(screen.getAllByTestId('ticket-row')[0]?.getAttribute('data-fresh')).toBe('true');
  });

  it('summarises several changes in one announcement', () => {
    const { rerender } = render(<TicketTable tickets={[]} loaded />);
    rerender(
      <TicketTable
        tickets={[makeTicket({ id: 'b', changeSeq: 2 }), makeTicket({ id: 'a', changeSeq: 1 })]}
        loaded
      />,
    );
    expect(screen.getByTestId('live-announcement').textContent).toBe(
      '2 tickets novos ou atualizados',
    );
  });

  it('shows empty and loading messages, and truncates very long lists', () => {
    const { rerender } = render(<TicketTable tickets={[]} loaded={false} />);
    expect(screen.getByTestId('ticket-empty').textContent).toContain('Carregando');
    rerender(<TicketTable tickets={[]} loaded />);
    expect(screen.getByTestId('ticket-empty').textContent).toContain('Nenhum ticket');
    const many = Array.from({ length: MAX_VISIBLE_ROWS + 5 }, (_, i) =>
      makeTicket({ id: `t${i}`, changeSeq: i + 1 }),
    );
    rerender(<TicketTable tickets={many} loaded />);
    expect(screen.getAllByTestId('ticket-row')).toHaveLength(MAX_VISIBLE_ROWS);
    expect(screen.getByTestId('ticket-truncated')).toBeTruthy();
    expect(screen.getByTestId('ticket-count').textContent).toBe(String(MAX_VISIBLE_ROWS + 5));
  });
});

describe('RequestCounter', () => {
  it('shows the total and the breakdown, updating as requests happen', () => {
    const counter = createRequestCounter();
    render(<RequestCounter counter={counter} />);
    expect(screen.getByTestId('request-count').textContent).toBe('0');
    act(() => {
      counter.increment('snapshot');
      counter.increment('poll');
      counter.increment('poll');
    });
    expect(screen.getByTestId('request-count').textContent).toBe('3');
    expect(screen.getByTestId('request-count-poll').textContent).toBe('2');
    expect(screen.getByTestId('request-count-snapshot').textContent).toBe('1');
  });
});

describe('ModeBadge and ConnectionStatus', () => {
  it('state the mode and the connection in text', () => {
    const { rerender } = render(<ModeBadge mode="polling" intervalMs={5000} />);
    expect(screen.getByTestId('mode-badge').textContent).toBe('Modo A: polling a cada 5000 ms');
    rerender(<ModeBadge mode="events" />);
    expect(screen.getByTestId('mode-badge').textContent).toBe('Modo B: eventos (SSE)');

    const status = render(<ConnectionStatus state="open" />);
    expect(status.getByTestId('connection-status').getAttribute('data-state')).toBe('open');
    status.rerender(<ConnectionStatus state="retry_wait" error="HTTP 503" />);
    expect(status.getByTestId('connection-error').textContent).toContain('HTTP 503');
  });
});

describe('NewTicketButton', () => {
  it('POSTs a ticket and reports success', async () => {
    const api = fakeApi();
    api.createTicket.mockResolvedValue(makeTicket({ id: 'n', title: 'Ticket de demonstração' }));
    render(<NewTicketButton api={api} />);
    fireEvent.click(screen.getByTestId('new-ticket-button'));
    await waitFor(() =>
      expect(screen.getByTestId('new-ticket-feedback').textContent).toContain('Criado:'),
    );
    expect(api.createTicket).toHaveBeenCalledOnce();
  });

  it('reports a failure', async () => {
    const api = fakeApi();
    api.createTicket.mockRejectedValue(new Error('HTTP 503'));
    render(<NewTicketButton api={api} />);
    fireEvent.click(screen.getByTestId('new-ticket-button'));
    await waitFor(() =>
      expect(screen.getByTestId('new-ticket-feedback').textContent).toContain('Falha ao criar'),
    );
  });
});
