/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        CompareChart.tsx
 * @description Accumulated HTTP requests of the two panels on one axis: polling climbs steadily while events stays flat.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { TimeSeriesCard } from '../../charts/TimeSeriesCard';
import type { ChartSeries } from '../../charts/LineChart';
import type { CounterHistory } from './useCounterHistory';

/** How much history the chart shows. */
const RANGE_MS = 120_000;

export function CompareChart({
  history,
  intervalMs,
}: {
  history: CounterHistory;
  intervalMs: number;
}) {
  const series: ChartSeries[] = [
    { id: 'polling', label: 'Polling', slot: 2, values: history.polling },
    { id: 'events', label: 'Eventos (SSE)', slot: 1, values: history.events },
  ];
  return (
    <TimeSeriesCard
      id="compare-requests"
      title="Requisições acumuladas"
      description="Total de HTTP de cada painel"
      help="Total de requisições HTTP de cada painel desde a abertura da página, no mesmo eixo."
      times={history.times}
      series={series}
      unit="count"
      yMin={0}
      gapMs={Math.max(5000, intervalMs * 3)}
      rangeMs={RANGE_MS}
      timeAxis="relative"
      fill
      compact
      legendInline
    />
  );
}
