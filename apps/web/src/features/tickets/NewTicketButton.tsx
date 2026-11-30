/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        NewTicketButton.tsx
 * @description Creates a demo ticket with POST /tickets; the row appears only when polling or the stream delivers it.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Api } from '../../lib/api';
import { Button } from '../../ui';
import styles from './NewTicketButton.module.css';

export interface NewTicketButtonProps {
  api: Api;
  /** Button text; the compare page says it creates one ticket for both panels. */
  label?: string;
}

type Feedback =
  { kind: 'idle' } | { kind: 'ok'; title: string } | { kind: 'error'; message: string };

const PRIORITIES = ['low', 'normal', 'high'] as const;

export function NewTicketButton({ api, label = 'Criar ticket' }: NewTicketButtonProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'idle' });

  async function create(): Promise<void> {
    setBusy(true);
    const stamp = new Date().toLocaleTimeString('pt-BR');
    const priority = PRIORITIES[Math.floor(Math.random() * PRIORITIES.length)] ?? 'normal';
    try {
      const ticket = await api.createTicket({
        title: `Ticket de demonstração ${stamp}`,
        description: 'Criado pelo botão do painel.',
        priority,
      });
      setFeedback({ kind: 'ok', title: ticket.title });
    } catch (err) {
      setFeedback({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  const text =
    feedback.kind === 'ok'
      ? `Criado: ${feedback.title}. Aguarde a entrega pelo painel.`
      : feedback.kind === 'error'
        ? `Falha ao criar: ${feedback.message}`
        : '';

  return (
    <div className={styles['wrap']}>
      <Button
        variant="primary"
        icon={Plus}
        data-testid="new-ticket-button"
        disabled={busy}
        onClick={() => void create()}
      >
        {busy ? 'Criando...' : label}
      </Button>
      <p
        className={styles['feedback']}
        data-kind={feedback.kind}
        role="status"
        title={text === '' ? undefined : text}
        data-testid="new-ticket-feedback"
      >
        {text}
      </p>
    </div>
  );
}
