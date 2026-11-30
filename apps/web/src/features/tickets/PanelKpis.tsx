/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        PanelKpis.tsx
 * @description KPI strip of one ticket panel (compare or single page): requests of this panel with the rate over 60 s, delivery p50 and p95 measured in this browser, events received per second and the ticket count.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Activity, ArrowDownToLine, Gauge, Ticket, Timer } from 'lucide-react';
import { useCallback } from 'react';
import { Sparkline } from '../../charts/Sparkline';
import { formatValue, noData, withUnit, type Formatted } from '../../domain/format';
import { useRequestRate, useRequestCounts } from '../../lib/requestCounter';
import { useSampledSeries } from '../../lib/useDomHelpers';
import { KpiCard, KpiStrip } from '../../ui';
import styles from './PanelKpis.module.css';
import { deliveryContexts, type PanelLayout } from './ticketsView';
import type { TicketsPageFeed } from './useTicketsFeed';

const CLOCK_PREMISE =
  'Entrega = hora do recebimento neste navegador (Date.now) menos o updatedAt do ticket. Premissa: navegador e servidor usam o mesmo relógio (mesma máquina no laboratório); com relógios diferentes o valor perde o sentido.';

const REQUESTS_HELP =
  'Requisições HTTP que este painel faz sozinho (snapshot, polling, resync, abertura do stream e escritas). As coletas de /metrics ficam de fora. A taxa conta as requisições dos últimos 60 s.';

export interface PanelKpisProps {
  page: TicketsPageFeed;
  layout: PanelLayout;
  /** Number of tickets shown in this panel (only the single-page layout has a card for it). */
  ticketCount: number;
}

export function PanelKpis({ page, layout, ticketCount }: PanelKpisProps) {
  const { mode, counter, delivery, intervalMs } = page;
  const { stats, ready } = delivery;
  const counts = useRequestCounts(counter);
  const perMinute = useRequestRate(counter);
  const readRate = useCallback(() => counter.recent(), [counter]);
  const rateHistory = useSampledSeries(readRate);

  const secs = (ms: number | null): Formatted =>
    ms === null || !ready ? noData() : formatValue('seconds', ms / 1000);
  const p50 = secs(stats.p50);
  const p95 = secs(stats.p95);
  const rate: Formatted = ready ? withUnit(formatValue('evps', stats.perSecond), 'ev/s') : noData();
  const contexts = deliveryContexts({ layout, mode, intervalMs, count: stats.count });
  const discarded =
    stats.discarded > 0
      ? ` ${stats.discarded} leitura(s) descartada(s) por relógio adiantado.`
      : '';
  const waiting = 'sem mudança ainda';
  const wide = layout === 'page';
  const polling = mode === 'polling' && intervalMs !== undefined;

  return (
    <section
      aria-labelledby={`${mode}-kpis-title`}
      className={styles['section']}
      data-testid="delivery-scoreboard"
    >
      <h2 id={`${mode}-kpis-title`} className="sr-only">
        Indicadores do painel {mode === 'polling' ? 'de polling' : 'de eventos'}
      </h2>
      <KpiStrip
        label={`Indicadores do painel ${mode === 'polling' ? 'de polling' : 'de eventos'}`}
        count={wide ? 5 : 4}
        wideFirst
      >
        <KpiCard
          id="requests"
          variant="cell"
          emphasis
          entity={mode}
          icon={Activity}
          label="Requisições HTTP deste painel"
          value={formatValue('count', perMinute).value}
          unit="req/min"
          context={
            <>
              total{' '}
              <output data-testid="request-count" aria-live="off">
                {counts.total}
              </output>
            </>
          }
          help={REQUESTS_HELP}
          spark={<Sparkline values={rateHistory} slot={mode === 'polling' ? 2 : 1} />}
        />
        <KpiCard
          id="delivery-p50"
          variant="cell"
          entity={mode}
          {...(wide ? { icon: Timer } : {})}
          waitingText={polling ? contexts.p50 : waiting}
          label="Entrega p50"
          value={p50.value}
          unit={p50.unit}
          noData={p50.value === noData().value}
          context={contexts.p50}
          help={`${CLOCK_PREMISE}${discarded}`}
        />
        <KpiCard
          id="delivery-p95"
          variant="cell"
          entity={mode}
          {...(wide ? { icon: Gauge } : {})}
          waitingText={polling && wide ? contexts.p95 : waiting}
          label="Entrega p95"
          value={p95.value}
          unit={p95.unit}
          noData={p95.value === noData().value}
          context={contexts.p95}
        />
        <KpiCard
          id="delivery-rate"
          variant="cell"
          entity={mode}
          {...(wide ? { icon: ArrowDownToLine } : {})}
          waitingText={waiting}
          label="Recebidos/s"
          value={rate.value}
          unit={rate.unit}
          noData={rate.value === noData().value}
          context="média 10 s"
          spark={
            <Sparkline values={ready ? stats.buckets : []} slot={mode === 'polling' ? 2 : 1} />
          }
        />
        {wide ? (
          <KpiCard
            id="tickets"
            variant="cell"
            entity={mode}
            icon={Ticket}
            label="Tickets"
            value={formatValue('count', ticketCount).value}
            context="carregados neste painel"
          />
        ) : null}
      </KpiStrip>
    </section>
  );
}
