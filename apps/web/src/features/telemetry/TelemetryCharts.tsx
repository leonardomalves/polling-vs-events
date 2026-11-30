/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TelemetryCharts.tsx
 * @description Charts of the telemetry page: the four of the main grid (database load, API requests, latency against the SLO, API CPU) and the ones inside the detail tabs, all on the same time axis.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo } from 'react';
import { BarChart } from '../../charts/BarChart';
import type { ChartSeries } from '../../charts/LineChart';
import { TimeSeriesCard } from '../../charts/TimeSeriesCard';
import { formatSeconds } from '../../domain/format';
import {
  latencyDistribution,
  seriesOf,
  type IndicatorId,
  type TelemetryPoint,
} from '../../domain/telemetry';
import { THRESHOLDS } from '../../domain/thresholds';
import { ChartCard } from '../../ui';
import type { TimeAxis } from './TimeRangeControl';
import { fmtCount } from './telemetryView';

export interface ChartContext {
  times: readonly number[];
  gapMs: number;
  rangeMs: number;
  timeAxis: TimeAxis;
}

type Slot = 1 | 2 | 3 | 4;

/** Sum of two series where a missing value counts as zero unless both are missing. */
export function addSeries(
  a: readonly (number | null)[],
  b: readonly (number | null)[],
): (number | null)[] {
  return a.map((x, i) => {
    const y = b[i] ?? null;
    return x === null && y === null ? null : (x ?? 0) + (y ?? 0);
  });
}

function line(
  view: readonly TelemetryPoint[],
  id: string,
  label: string,
  indicator: IndicatorId,
  slot: Slot,
  area = false,
): ChartSeries {
  return { id, label, slot, values: seriesOf(view, indicator), area };
}

/** Chart A: database queries per second by the `kind` the API labels them with. */
export function DatabaseLoadChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  return (
    <TimeSeriesCard
      id="db"
      title="Carga no banco"
      description="Queries/s no Postgres, por tipo (kind)"
      help="Queries por segundo no Postgres, por tipo de requisição (rótulo kind que a API põe em cada query)."
      series={[
        line(view, 'snapshot', 'Snapshot', 'dbSnapshot', 3),
        line(view, 'poll', 'Polling', 'dbPoll', 2),
        line(view, 'write', 'Escrita', 'dbWriteKind', 1),
        line(view, 'other', 'Outros', 'dbOther', 4),
      ]}
      unit="qps"
      stacked
      fill
      compact
      {...common}
    />
  );
}

/** Chart B: HTTP requests per second by kind (probes, /metrics and /stream excluded). */
export function ApiRequestsChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  const rest = addSeries(seriesOf(view, 'httpResync'), seriesOf(view, 'httpOther'));
  return (
    <TimeSeriesCard
      id="http"
      title="Requisições na API"
      description="Requisições/s por tipo, sem sondas"
      help="Requisições por segundo por tipo, sem /metrics, /healthz, /readyz e /stream."
      series={[
        line(view, 'snapshot', 'Snapshot', 'httpSnapshot', 3),
        line(view, 'poll', 'Polling', 'httpPoll', 2),
        line(view, 'write', 'Escrita', 'httpWrite', 1),
        { id: 'rest', label: 'Resync e outros', slot: 4, values: rest },
      ]}
      unit="reqps"
      stacked
      fill
      compact
      {...common}
    />
  );
}

/** Chart C: p95 of three latencies against the two SLO lines (p50 of the HTTP responses in the tooltip). */
export function LatencyChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  const slo = THRESHOLDS.sseLagP95Seconds;
  return (
    <TimeSeriesCard
      id="latency"
      title="Latência p95 × SLO"
      description="p95 em 1 min; tracejado = 50 e 200 ms"
      help="Janela de 1 min. As linhas tracejadas são os limites de 50 ms (atenção) e de 200 ms (crítico)."
      series={[
        line(view, 'http', 'HTTP', 'httpP95', 3),
        line(view, 'lag', 'Lag no servidor', 'sseLagP95', 1),
        line(view, 'db', 'Banco', 'dbP95', 2),
      ]}
      unit="seconds"
      thresholds={[
        { value: slo.attentionAbove, label: '50 ms' },
        { value: slo.criticalAtOrAbove, label: '200 ms' },
      ]}
      tooltipExtras={[
        { id: 'http-p50', label: 'HTTP p50', values: seriesOf(view, 'httpP50'), unit: 'seconds' },
      ]}
      fill
      compact
      {...common}
    />
  );
}

/** Chart D: where the cost goes (the CPU of the API process). */
export function CostChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  return (
    <TimeSeriesCard
      id="cpu"
      title="Para onde vai o custo"
      description="CPU da API, em % de um núcleo"
      help="CPU da API, em % de um núcleo. No modo eventos o custo sai do banco e vem para cá."
      series={[line(view, 'cpu', 'CPU da API', 'cpuPct', 2, true)]}
      unit="percent"
      fill
      compact
      {...common}
    />
  );
}

// ---- charts of the detail tabs ---------------------------------------------------------------

export function LatencyDistribution({
  view,
  rangeLabel,
}: {
  view: readonly TelemetryPoint[];
  rangeLabel: string;
}) {
  const dist = useMemo(() => latencyDistribution(view), [view]);
  return (
    <ChartCard
      id="latency-dist"
      title="Distribuição da latência HTTP"
      description={`Requisições por faixa, em ${rangeLabel}`}
      help={`Requisições por faixa de duração na janela de ${rangeLabel}.`}
      fill
      compact
      table={{
        caption: 'Requisições HTTP por faixa de duração.',
        firstColumn: 'Faixa',
        columns: ['Requisições'],
        rows: dist.map((b) => ({
          key: String(b.upper),
          head:
            b.upper === Number.POSITIVE_INFINITY
              ? `> ${formatSeconds(b.lower).text}`
              : `≤ ${formatSeconds(b.upper).text}`,
          cells: [fmtCount(b.count)],
        })),
      }}
    >
      {() => <BarChart id="latency-dist" buckets={dist} />}
    </ChartCard>
  );
}

export function ErrorsChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  return (
    <TimeSeriesCard
      id="http-errors"
      title="Erros: respostas 5xx"
      description="% de respostas 5xx; tracejado = limites"
      help="Percentual de respostas 5xx; as linhas tracejadas são os limites de atenção e crítico."
      series={[line(view, 'err', '% de 5xx', 'httpErrorPct', 1)]}
      unit="percent"
      thresholds={[
        { value: THRESHOLDS.httpErrorPct.attentionAbove, label: 'atenção 0,1 %' },
        { value: THRESHOLDS.httpErrorPct.criticalAtOrAbove, label: 'crítico 1 %' },
      ]}
      fill
      compact
      {...common}
    />
  );
}

export function SaturationChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  return (
    <TimeSeriesCard
      id="saturation"
      title="Saturação: capacidade em uso"
      description="Buffer e conexões SSE, em % do limite"
      help="Buffer de replay e conexões SSE, em % do configurado."
      series={[
        line(view, 'replay', 'Buffer de replay', 'replayFillPct', 1),
        line(view, 'conn', 'Conexões SSE', 'sseClientsPct', 2),
      ]}
      unit="percent"
      yMin={0}
      yMax={100}
      thresholds={[{ value: 90, label: 'atenção 90 %' }]}
      fill
      compact
      {...common}
    />
  );
}

export function EventsChart({
  view,
  common,
}: {
  view: readonly TelemetryPoint[];
  common: ChartContext;
}) {
  return (
    <TimeSeriesCard
      id="events"
      title="Eventos por segundo"
      description="Publicados, recebidos e frames enviados"
      help="Publicados no Redis, recebidos pela assinatura e frames escritos nos clientes SSE."
      series={[
        line(view, 'pub', 'Publicados', 'eventsPublished', 1),
        line(view, 'rec', 'Recebidos', 'eventsReceived', 2),
        line(view, 'sent', 'Frames', 'eventsSent', 3),
      ]}
      unit="evps"
      fill
      compact
      {...common}
    />
  );
}
