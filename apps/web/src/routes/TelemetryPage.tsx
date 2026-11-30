/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TelemetryPage.tsx
 * @description Telemetry dashboard (/telemetry): scoreboards and charts by the four golden signals, events and data, fed by GET /metrics.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useMemo, useState, type ReactNode } from 'react';
import { BarChart } from '../components/telemetry/BarChart';
import { ChartCard, TimeSeriesCard } from '../components/telemetry/ChartCard';
import { Gauge } from '../components/telemetry/Gauge';
import { HealthBanner } from '../components/telemetry/HealthBanner';
import { StatTile } from '../components/telemetry/StatTile';
import {
  RANGES,
  TimeRangeControl,
  type RangeId,
  type TimeAxis,
} from '../components/telemetry/TimeRangeControl';
import type { ChartSeries } from '../components/telemetry/LineChart';
import {
  formatAge,
  formatSeconds,
  formatValue,
  noData,
  type Formatted,
  type UnitKind,
} from '../domain/format';
import {
  latencyDistribution,
  seriesOf,
  sumRecent,
  trendOf,
  windowPoints,
  type IndicatorId,
} from '../domain/telemetry';
import {
  THRESHOLDS,
  levelsFor,
  summarizeHealth,
  type Level,
  type StatId,
} from '../domain/thresholds';
import { config } from '../lib/config';
import { useNow } from '../lib/useDomHelpers';
import { useTelemetry } from '../lib/useTelemetry';

interface TileSpec {
  id: StatId;
  label: string;
  indicator: IndicatorId | null;
  unit: UnitKind;
  slot?: 1 | 2 | 3;
}

const TILE_SPECS: Record<StatId, TileSpec> = {
  'http-rps': { id: 'http-rps', label: 'Tráfego da API', indicator: 'httpRps', unit: 'reqps' },
  'http-p50': { id: 'http-p50', label: 'Latência HTTP p50', indicator: 'httpP50', unit: 'seconds' },
  'http-p95': { id: 'http-p95', label: 'Latência HTTP p95', indicator: 'httpP95', unit: 'seconds' },
  'db-reads': { id: 'db-reads', label: 'Leituras no banco', indicator: 'dbReads', unit: 'qps' },
  'db-writes': {
    id: 'db-writes',
    label: 'Escritas no banco',
    indicator: 'dbWrites',
    unit: 'qps',
    slot: 2,
  },
  'db-p95': { id: 'db-p95', label: 'Consulta no banco p95', indicator: 'dbP95', unit: 'seconds' },
  'events-published': {
    id: 'events-published',
    label: 'Eventos publicados',
    indicator: 'eventsPublished',
    unit: 'evps',
  },
  'events-received': {
    id: 'events-received',
    label: 'Eventos recebidos',
    indicator: 'eventsReceived',
    unit: 'evps',
    slot: 2,
  },
  'events-sent': {
    id: 'events-sent',
    label: 'Enviados aos clientes',
    indicator: 'eventsSent',
    unit: 'evps',
    slot: 3,
  },
  'sse-lag-p95': {
    id: 'sse-lag-p95',
    label: 'Lag da difusão SSE p95',
    indicator: 'sseLagP95',
    unit: 'seconds',
  },
  'error-rate': {
    id: 'error-rate',
    label: 'Respostas 5xx',
    indicator: 'httpErrorPct',
    unit: 'percent',
  },
  'publish-errors': {
    id: 'publish-errors',
    label: 'Erros de publicação (1 min)',
    indicator: null,
    unit: 'count',
  },
  'sse-dropped': {
    id: 'sse-dropped',
    label: 'Conexões SSE derrubadas',
    indicator: null,
    unit: 'count',
  },
  'sse-rejected': {
    id: 'sse-rejected',
    label: 'Conexões SSE recusadas',
    indicator: null,
    unit: 'count',
  },
  'sse-clients': {
    id: 'sse-clients',
    label: 'Clientes SSE conectados',
    indicator: 'sseClients',
    unit: 'count',
  },
  'replay-fill': {
    id: 'replay-fill',
    label: 'Buffer de replay',
    indicator: 'replayFillPct',
    unit: 'percent',
  },
  'replay-floor': {
    id: 'replay-floor',
    label: 'Piso de cobertura do replay',
    indicator: 'replayFloor',
    unit: 'count',
  },
  'pool-waiting': {
    id: 'pool-waiting',
    label: 'Espera no pool do banco',
    indicator: 'poolWaiting',
    unit: 'count',
  },
  cpu: { id: 'cpu', label: 'CPU da API (% de um núcleo)', indicator: 'cpuPct', unit: 'percent' },
  memory: { id: 'memory', label: 'Memória residente', indicator: 'memBytes', unit: 'bytes' },
  'event-loop': {
    id: 'event-loop',
    label: 'Atraso do event loop p99',
    indicator: 'eventLoopLag',
    unit: 'seconds',
  },
};

const SECTIONS: readonly { id: string; title: string; hint: string; tiles: readonly StatId[] }[] = [
  {
    id: 'traffic',
    title: 'Tráfego',
    hint: 'Requisições por segundo, sem /metrics, /healthz, /readyz e /stream.',
    tiles: ['http-rps'],
  },
  {
    id: 'latency',
    title: 'Latência',
    hint: 'Quantis sobre uma janela móvel de 10 s (histogramas do Prometheus).',
    tiles: ['http-p95', 'http-p50', 'db-p95', 'sse-lag-p95'],
  },
  {
    id: 'errors',
    title: 'Erros',
    hint: 'Respostas 5xx, falhas de publicação e conexões SSE perdidas.',
    tiles: ['error-rate', 'publish-errors', 'sse-dropped', 'sse-rejected'],
  },
  {
    id: 'saturation',
    title: 'Saturação',
    hint: 'Quanto da capacidade configurada está em uso e o custo do processo da API.',
    tiles: [
      'sse-clients',
      'replay-fill',
      'replay-floor',
      'pool-waiting',
      'cpu',
      'memory',
      'event-loop',
    ],
  },
  {
    id: 'events',
    title: 'Entrega de eventos',
    hint: 'Do PUBLISH no Redis até o frame escrito no socket do cliente.',
    tiles: ['events-published', 'events-received', 'events-sent'],
  },
  {
    id: 'data',
    title: 'Dados',
    hint: 'Queries enviadas ao Postgres, por tipo de operação.',
    tiles: ['db-reads', 'db-writes'],
  },
];

const ONE_MINUTE = 60_000;

function withUnit(f: Formatted, unit: string): Formatted {
  return f.value === noData().value ? f : { value: f.value, unit, text: `${f.value} ${unit}` };
}

function fmtCount(n: number | null): string {
  return n === null ? 'sem dados' : new Intl.NumberFormat('pt-BR').format(n);
}

function limitText(id: StatId): string | undefined {
  switch (id) {
    case 'sse-clients':
      return `Atenção acima de ${THRESHOLDS.sseCapacityPct.attentionAbove} % da capacidade.`;
    case 'replay-fill':
      return `Atenção acima de ${THRESHOLDS.replayFillPct.attentionAbove} % do teto.`;
    case 'pool-waiting':
      return 'Atenção quando houver requisição esperando conexão.';
    case 'error-rate':
      return `Atenção acima de ${new Intl.NumberFormat('pt-BR').format(THRESHOLDS.httpErrorPct.attentionAbove)} %; crítico a partir de ${THRESHOLDS.httpErrorPct.criticalAtOrAbove} %.`;
    case 'sse-lag-p95':
      return 'Atenção acima de 50 ms; crítico a partir de 200 ms.';
    case 'publish-errors':
      return 'Atenção com qualquer erro no último minuto.';
    default:
      return undefined;
  }
}

export function TelemetryPage() {
  const feed = useTelemetry({
    url: `${config.apiBaseUrl}/metrics`,
    intervalMs: config.telemetryIntervalMs,
  });
  const [range, setRange] = useState<RangeId>('5m');
  const [axis, setAxis] = useState<TimeAxis>('relative');
  const now = useNow(500);

  const rangeMs = RANGES.find((r) => r.id === range)?.ms ?? 300_000;
  const intervalMs = config.telemetryIntervalMs;
  const gapMs = intervalMs * 3;
  const points = feed.points;
  const view = useMemo(() => windowPoints(points, rangeMs), [points, rangeMs]);
  const times = useMemo(() => view.map((p) => p.t), [view]);

  const clock = feed.paused && feed.lastCollectedAt !== null ? feed.lastCollectedAt : now;
  const ageMs = feed.lastCollectedAt === null ? null : Math.max(0, clock - feed.lastCollectedAt);
  const health = summarizeHealth({ points, collection: feed.state, ageMs, intervalMs });
  const levels = useMemo(() => levelsFor(points), [points]);
  const last = points[points.length - 1];

  const series = (
    id: string,
    label: string,
    indicator: IndicatorId,
    slot: 1 | 2 | 3,
    area = false,
  ): ChartSeries => ({ id, label, slot, values: seriesOf(view, indicator), area });

  const tile = (id: StatId): ReactNode => {
    const spec = TILE_SPECS[id];
    const v = last?.v;
    const level: Level = levels[id];
    let formatted: Formatted =
      spec.indicator === null || v === undefined
        ? noData()
        : formatValue(spec.unit, v[spec.indicator]);
    let detail = limitText(id);
    let gauge: ReactNode = null;

    switch (id) {
      case 'publish-errors':
        formatted = formatValue('count', sumRecent(points, 'publishErrorsDelta', ONE_MINUTE));
        detail = `${limitText(id) ?? ''} Total desde o início da API: ${fmtCount(v?.publishErrorsTotal ?? null)}.`;
        break;
      case 'sse-dropped': {
        const parts = [v?.droppedSlow, v?.droppedError, v?.droppedShutdown];
        const total = parts.every((p) => p === null || p === undefined)
          ? null
          : parts.reduce<number>((a, b) => a + (b ?? 0), 0);
        formatted = formatValue('count', total);
        detail = `Desde o início da API. Lentos ${fmtCount(v?.droppedSlow ?? null)} · erro ${fmtCount(v?.droppedError ?? null)} · encerramento ${fmtCount(v?.droppedShutdown ?? null)}.`;
        break;
      }
      case 'sse-rejected':
        formatted = formatValue('count', v?.rejectedTotal ?? null);
        detail = 'Recusadas por capacidade (503), desde o início da API.';
        break;
      case 'sse-clients':
        formatted = withUnit(formatted, 'conexões');
        detail = `${v?.sseMax == null ? 'Capacidade desconhecida' : `de ${fmtCount(v.sseMax)} (${formatValue('percent', v.sseClientsPct).text})`}. ${limitText(id) ?? ''}`;
        gauge = (
          <Gauge
            percent={v?.sseClientsPct ?? null}
            level={level}
            limit={THRESHOLDS.sseCapacityPct.attentionAbove}
            label="Conexões SSE em uso"
            valueText={`${fmtCount(v?.sseClients ?? null)} de ${fmtCount(v?.sseMax ?? null)} conexões`}
            testId="gauge-sse-clients"
          />
        );
        break;
      case 'replay-fill':
        detail = `${fmtCount(v?.replaySize ?? null)} de ${fmtCount(v?.replayMax ?? null)} eventos. ${limitText(id) ?? ''}`;
        gauge = (
          <Gauge
            percent={v?.replayFillPct ?? null}
            level={level}
            limit={THRESHOLDS.replayFillPct.attentionAbove}
            label="Buffer de replay ocupado"
            valueText={`${fmtCount(v?.replaySize ?? null)} de ${fmtCount(v?.replayMax ?? null)} eventos`}
            testId="gauge-replay-fill"
          />
        );
        break;
      case 'replay-floor':
        detail = 'Menor id que ainda pode ser reenviado sem reset.';
        break;
      case 'pool-waiting':
        formatted = withUnit(formatted, 'esperando');
        detail = `Pool: ${fmtCount(v?.poolTotal ?? null)} conexões, ${fmtCount(v?.poolIdle ?? null)} ociosas. ${limitText(id) ?? ''}`;
        break;
      case 'http-rps':
        detail = 'Exclui /metrics, /healthz, /readyz e /stream.';
        break;
      case 'event-loop':
        detail = 'Atraso do laço de eventos do Node.js (p99 do runtime).';
        break;
      default:
        break;
    }
    const spark = spec.indicator === null ? undefined : seriesOf(view, spec.indicator);
    return (
      <StatTile
        key={id}
        id={id}
        label={spec.label}
        formatted={formatted}
        level={level}
        trend={
          spark === undefined ? null : trendOf(seriesOf(points, spec.indicator as IndicatorId))
        }
        {...(spark === undefined ? {} : { spark })}
        {...(spec.slot === undefined ? {} : { sparkSlot: spec.slot })}
        {...(detail === undefined ? {} : { detail: detail.trim() })}
      >
        {gauge}
      </StatTile>
    );
  };

  const common = { times, gapMs, rangeMs, timeAxis: axis } as const;
  const dist = useMemo(() => latencyDistribution(view), [view]);

  const freshness =
    feed.state === 'connecting'
      ? 'Aguardando a primeira coleta…'
      : feed.paused
        ? 'Coleta pausada'
        : ageMs === null
          ? 'Sem coleta'
          : `Última coleta há ${formatAge(ageMs)}`;

  return (
    <div className="telemetry" data-testid="telemetry-page">
      <header className="dashboard-head">
        <h1>Telemetria da API</h1>
        <span className="badge" data-testid="telemetry-interval">
          coleta a cada {formatSeconds(intervalMs / 1000).text}
        </span>
      </header>
      <p className="lead">
        Leitura direta de <code>GET /metrics</code> (formato do Prometheus), guardada só neste
        navegador. Nada aqui consulta o banco.
      </p>

      <HealthBanner summary={health} paused={feed.paused} />

      <div className="controls" role="region" aria-label="Controles do painel">
        <TimeRangeControl value={range} onChange={setRange} axis={axis} onAxisChange={setAxis} />
        <button
          type="button"
          className="seg seg-action"
          onClick={feed.paused ? feed.resume : feed.pause}
          aria-pressed={feed.paused}
          data-testid="telemetry-pause"
        >
          {feed.paused ? 'Retomar coleta' : 'Pausar coleta'}
        </button>
        <p
          className={`freshness${feed.state === 'ok' || feed.paused ? '' : ' freshness-bad'}`}
          data-testid="telemetry-freshness"
        >
          {freshness}
          {feed.state === 'stale' || feed.state === 'error'
            ? ` · falha na coleta (${feed.error ?? 'erro'}), tentando de novo`
            : ''}
        </p>
      </div>

      {SECTIONS.map((section) => (
        <section
          key={section.id}
          className="t-section"
          aria-labelledby={`sec-${section.id}`}
          data-testid={`section-${section.id}`}
        >
          <h2 id={`sec-${section.id}`}>{section.title}</h2>
          <p className="section-hint">{section.hint}</p>
          <div className="tiles">{section.tiles.map(tile)}</div>
          <div className="charts">
            {section.id === 'traffic' ? (
              <TimeSeriesCard
                id="http"
                title="HTTP: requisições por segundo"
                description="Todas as rotas da API, exceto sondas, métricas e o stream."
                series={[series('rps', 'req/s', 'httpRps', 1, true)]}
                unit="reqps"
                {...common}
              />
            ) : null}
            {section.id === 'latency' ? (
              <>
                <TimeSeriesCard
                  id="latency"
                  title="Latência: HTTP e consulta no banco"
                  description="p50 e p95 das respostas HTTP e p95 das consultas, em milissegundos."
                  series={[
                    series('p50', 'HTTP p50', 'httpP50', 1),
                    series('p95', 'HTTP p95', 'httpP95', 2),
                    series('db95', 'Banco p95', 'dbP95', 3),
                  ]}
                  unit="seconds"
                  {...common}
                />
                <ChartCard
                  id="latency-dist"
                  title="Distribuição da latência HTTP"
                  description={`Requisições por faixa de duração na janela de ${RANGES.find((r) => r.id === range)?.label ?? ''}.`}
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
              </>
            ) : null}
            {section.id === 'errors' ? (
              <TimeSeriesCard
                id="http-errors"
                title="Erros: respostas 5xx"
                description="Percentual das respostas com status 5xx. As linhas tracejadas são os limites de atenção e crítico."
                series={[series('err', '% de 5xx', 'httpErrorPct', 1)]}
                unit="percent"
                thresholds={[
                  { value: THRESHOLDS.httpErrorPct.attentionAbove, label: 'atenção 0,1 %' },
                  { value: THRESHOLDS.httpErrorPct.criticalAtOrAbove, label: 'crítico 1 %' },
                ]}
                {...common}
              />
            ) : null}
            {section.id === 'saturation' ? (
              <>
                <TimeSeriesCard
                  id="saturation"
                  title="Saturação: capacidade em uso"
                  description="Buffer de replay e conexões SSE como percentual do que foi configurado."
                  series={[
                    series('replay', 'Buffer de replay', 'replayFillPct', 1),
                    series('conn', 'Conexões SSE', 'sseClientsPct', 2),
                  ]}
                  unit="percent"
                  yMin={0}
                  yMax={100}
                  thresholds={[{ value: 90, label: 'atenção 90 %' }]}
                  {...common}
                />
                <TimeSeriesCard
                  id="cpu"
                  title="Recursos: CPU da API"
                  description="Tempo de CPU do processo, em percentual de um núcleo."
                  series={[series('cpu', 'CPU', 'cpuPct', 1, true)]}
                  unit="percent"
                  {...common}
                />
                <TimeSeriesCard
                  id="memory"
                  title="Recursos: memória residente"
                  description="Memória física usada pelo processo da API."
                  series={[series('mem', 'Memória', 'memBytes', 1)]}
                  unit="bytes"
                  yMin="auto"
                  {...common}
                />
              </>
            ) : null}
            {section.id === 'events' ? (
              <>
                <TimeSeriesCard
                  id="events"
                  title="Eventos por segundo"
                  description="Publicados no Redis, recebidos pela assinatura e escritos nos clientes SSE."
                  series={[
                    series('pub', 'Publicados', 'eventsPublished', 1),
                    series('rec', 'Recebidos', 'eventsReceived', 2),
                    series('sent', 'Enviados aos clientes', 'eventsSent', 3),
                  ]}
                  unit="evps"
                  {...common}
                />
                <TimeSeriesCard
                  id="sse-clients"
                  title="Clientes SSE conectados"
                  description="Conexões abertas no momento."
                  series={[series('clients', 'Clientes', 'sseClients', 1)]}
                  unit="count"
                  {...common}
                />
              </>
            ) : null}
            {section.id === 'data' ? (
              <TimeSeriesCard
                id="db"
                title="Banco: leituras e escritas por segundo"
                description="Queries enviadas ao Postgres pelo repositório, por tipo."
                series={[
                  series('reads', 'Leituras', 'dbReads', 1, true),
                  series('writes', 'Escritas', 'dbWrites', 2),
                ]}
                unit="qps"
                {...common}
              />
            ) : null}
          </div>
        </section>
      ))}
    </div>
  );
}
