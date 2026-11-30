/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        DeliveryScoreboard.tsx
 * @description Compact client-side delivery scoreboard (latency p50/p95, events per second, mini chart) for /polling and /events.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { formatValue, noData } from '../domain/format';
import type { DeliveryFeed } from '../lib/useDeliveryStats';
import { Sparkline } from './telemetry/Sparkline';
import { StatTile } from './telemetry/StatTile';

export function DeliveryScoreboard({ feed }: { feed: DeliveryFeed }) {
  const { stats, ready } = feed;
  const secs = (ms: number | null) => (ms === null ? noData() : formatValue('seconds', ms / 1000));
  return (
    <section
      className="delivery"
      aria-labelledby="delivery-title"
      data-testid="delivery-scoreboard"
    >
      <h2 id="delivery-title">Placares de entrega (medidos neste navegador)</h2>
      <div className="tiles tiles-compact">
        <StatTile
          id="delivery-p50"
          label="Latência de entrega p50"
          formatted={ready ? secs(stats.p50) : noData()}
          level="ok"
          showLevel={false}
          detail={`${stats.count} ${stats.count === 1 ? 'mudança medida' : 'mudanças medidas'} no último minuto`}
        />
        <StatTile
          id="delivery-p95"
          label="Latência de entrega p95"
          formatted={ready ? secs(stats.p95) : noData()}
          level="ok"
          showLevel={false}
        />
        <StatTile
          id="delivery-rate"
          label="Eventos recebidos por segundo"
          formatted={ready ? formatValue('evps', stats.perSecond) : noData()}
          level="ok"
          showLevel={false}
          detail="Média dos últimos 10 s."
        />
        <div className="stat stat-chart" data-testid="delivery-chart">
          <h3 className="stat-label">Recebidos por segundo (último minuto)</h3>
          <Sparkline values={ready ? stats.buckets : []} />
        </div>
      </div>
      <p className="section-hint">
        Latência = hora do recebimento (Date.now) menos o updatedAt do ticket. Premissa: navegador e
        servidor usam o mesmo relógio (mesma máquina no laboratório); com relógios diferentes o
        valor perde o sentido.
        {stats.discarded > 0
          ? ` ${stats.discarded} leitura(s) descartada(s) por relógio adiantado.`
          : ''}
      </p>
    </section>
  );
}
