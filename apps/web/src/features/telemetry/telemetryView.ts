/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetryView.ts
 * @description View-model of the telemetry page: the seven KPIs (value, window, limit, freshness), the event flow, the detail tabs and the freshness and API sentences, all derived from the telemetry points.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { DetailTabId } from '../../domain/telemetryPrefs';
import {
  formatAge,
  formatSeconds,
  formatValue,
  noData,
  NO_DATA,
  withUnit,
  type Formatted,
  type UnitKind,
} from '../../domain/format';
import {
  MIN_QUANTILE_SAMPLES,
  RATE_WINDOW_MS,
  QUANTILE_WINDOW_MS,
  meanRecent,
  seriesOf,
  sumRecent,
  trendOf,
  type IndicatorId,
  type TelemetryPoint,
  type TrendInfo,
} from '../../domain/telemetry';
import {
  THRESHOLDS,
  levelsFor,
  type CollectionState,
  type Level,
  type StatId,
} from '../../domain/thresholds';

/** Abstract icon name; the component maps it to a glyph so this module stays free of UI code. */
export type KpiIconKey = 'database' | 'traffic' | 'lag' | 'error' | 'clients' | 'fanout' | 'cpu';

/** The seven indicators of the strip, in reading order. */
export type KpiId =
  'db-reads' | 'http-rps' | 'sse-lag-p95' | 'error-rate' | 'sse-clients' | 'fanout' | 'cpu';

export const KPI_ORDER: readonly KpiId[] = [
  'db-reads',
  'http-rps',
  'sse-lag-p95',
  'error-rate',
  'sse-clients',
  'fanout',
  'cpu',
];

export interface KpiSpec {
  id: KpiId;
  label: string;
  /** Indicator that feeds the sparkline; null when the KPI has none. */
  indicator: IndicatorId | null;
  unit: UnitKind;
  /** Categorical color slot of the sparkline. */
  slot: 1 | 2 | 3 | 4;
  icon: KpiIconKey;
  /** True when the dashboard defines a limit for it (the only KPIs that can show a state chip). */
  hasLimit: boolean;
  /** Only the rate KPIs draw a sparkline. */
  spark: boolean;
}

export const KPI_SPECS: Record<KpiId, KpiSpec> = {
  'db-reads': {
    id: 'db-reads',
    label: 'Leituras no banco',
    indicator: 'dbReads',
    unit: 'qps',
    slot: 3,
    icon: 'database',
    hasLimit: false,
    spark: true,
  },
  'http-rps': {
    id: 'http-rps',
    label: 'Requisições na API',
    indicator: 'httpRps',
    unit: 'reqps',
    slot: 1,
    icon: 'traffic',
    hasLimit: false,
    spark: true,
  },
  'sse-lag-p95': {
    id: 'sse-lag-p95',
    label: 'Lag no servidor',
    indicator: 'sseLagP95',
    unit: 'seconds',
    slot: 1,
    icon: 'lag',
    hasLimit: true,
    spark: false,
  },
  'error-rate': {
    id: 'error-rate',
    label: 'Erros 5xx',
    indicator: 'httpErrorPct',
    unit: 'percent',
    slot: 1,
    icon: 'error',
    hasLimit: true,
    spark: false,
  },
  'sse-clients': {
    id: 'sse-clients',
    label: 'Conexões SSE',
    indicator: 'sseClients',
    unit: 'count',
    slot: 1,
    icon: 'clients',
    hasLimit: true,
    spark: false,
  },
  fanout: {
    id: 'fanout',
    label: 'Fan-out · 1 min',
    indicator: 'eventsFanout',
    unit: 'count',
    slot: 1,
    icon: 'fanout',
    hasLimit: true,
    spark: false,
  },
  cpu: {
    id: 'cpu',
    label: 'CPU da API',
    indicator: 'cpuPct',
    unit: 'percent',
    slot: 2,
    icon: 'cpu',
    hasLimit: false,
    spark: true,
  },
};

export interface MeterView {
  percent: number | null;
  /** Position (0 to 100) of the attention limit. */
  limit: number;
  label: string;
  valueText: string;
  testId: string;
}

export interface KpiView {
  id: KpiId;
  label: string;
  /** Number part of the value ("sem dados" when there is no reading). */
  value: string;
  /** Unit with the window it refers to, e.g. "q/s · 10 s" or "ms · p95 · 1 min". */
  unit: string;
  noData: boolean;
  /** Footer text of a card without a value ("amostra insuficiente", "API reiniciada"...); undefined for the default. */
  waiting: string | undefined;
  /** The reading is older than the freshness limit: dimmed, and the last value is not shown as current. */
  stale: boolean;
  level: Level;
  hasLimit: boolean;
  icon: KpiIconKey;
  /** Fixed entity color of the KPI: the events delivery path is blue; null for the rest. */
  entity: 'events' | null;
  /** One short line for the footer (context or subtitle). */
  context: string | undefined;
  /** Longer explanation: the limits that apply and the origin of the number. */
  help: string | undefined;
  trend: TrendInfo | null;
  /** Sparkline values over the selected window (null when the KPI has no series). */
  spark: readonly (number | null)[] | null;
  sparkSlot: 1 | 2 | 3 | 4;
  meter: MeterView | null;
}

export function fmtCount(n: number | null | undefined): string {
  return n === null || n === undefined ? 'sem dados' : new Intl.NumberFormat('pt-BR').format(n);
}

function pt(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(n);
}

const ORIGIN_NOTE = {
  presentation: 'escolha de apresentação',
  slo: 'SLO do projeto',
  'alerts.yml': 'regra de alerta',
} as const;

/** The limit sentence of a KPI, naming where each limit comes from. */
export function limitText(id: KpiId): string | undefined {
  switch (id) {
    case 'sse-clients': {
      const t = THRESHOLDS.sseCapacityPct;
      return `Atenção acima de ${t.attentionAbove} % da capacidade (${ORIGIN_NOTE[t.origin]}); crítico em ${t.criticalAtOrAbove} %, quando novas conexões levam 503 (${ORIGIN_NOTE[t.criticalOrigin]}).`;
    }
    case 'error-rate': {
      const t = THRESHOLDS.httpErrorPct;
      return `Atenção acima de ${pt(t.attentionAbove)} % (${ORIGIN_NOTE[t.origin]}); crítico a partir de ${t.criticalAtOrAbove} % (${ORIGIN_NOTE[t.criticalOrigin]}).`;
    }
    case 'sse-lag-p95': {
      const t = THRESHOLDS.sseLagP95Seconds;
      return `Atenção acima de ${t.attentionAbove * 1000} ms; crítico a partir de ${t.criticalAtOrAbove * 1000} ms (${ORIGIN_NOTE[t.origin]}).`;
    }
    case 'fanout': {
      const t = THRESHOLDS.eventsGap;
      return `Atenção quando faltam mais de ${t.attentionAbove} evento(s) recebido(s) em relação aos publicados na janela (${ORIGIN_NOTE[t.origin]}).`;
    }
    default:
      return undefined;
  }
}

function join(...parts: readonly (string | undefined)[]): string | undefined {
  const text = parts
    .filter((p): p is string => p !== undefined && p.trim() !== '')
    .join(' ')
    .trim();
  return text === '' ? undefined : text;
}

export interface KpiInput {
  /** The whole retained history (trend and level are computed over it). */
  points: readonly TelemetryPoint[];
  /** The part of the history inside the selected time window (sparklines). */
  view: readonly TelemetryPoint[];
  /** True when the newest reading is older than the freshness limit. */
  stale?: boolean;
}

const MINUTE = '1 min';
const TEN_SECONDS = `${RATE_WINDOW_MS / 1000} s`;

/** Builds the view-model of one KPI from the telemetry points. Pure: the same points give the same view. */
export function buildKpiView(id: KpiId, input: KpiInput, levels?: Record<StatId, Level>): KpiView {
  const s = KPI_SPECS[id];
  const { points, view, stale = false } = input;
  const v = points[points.length - 1]?.v;
  const level: Level = (levels ?? levelsFor(points))[id];
  const restarted = v?.restarted === 1;

  let formatted: Formatted = noData();
  let unit = '';
  let waiting: string | undefined;
  let context: string | undefined;
  let help: string | undefined;
  let meter: MeterView | null = null;

  switch (id) {
    case 'db-reads': {
      const reads = meanRecent(points, 'dbReads', RATE_WINDOW_MS);
      const writes = meanRecent(points, 'dbWrites', RATE_WINDOW_MS);
      formatted = withUnit(formatValue('qps', reads), 'q/s');
      unit = `q/s · ${TEN_SECONDS}`;
      context = writes === null ? undefined : `escritas ${formatValue('qps', writes).value} q/s`;
      help =
        'Queries de leitura enviadas ao Postgres (db_queries_total, op=read), em média nos últimos 10 s. Sem limiar: o número sozinho não diz se é bom ou ruim, o que importa é de onde vem (gráfico "Carga no banco").';
      break;
    }
    case 'http-rps': {
      const rps = meanRecent(points, 'httpRps', RATE_WINDOW_MS);
      formatted = withUnit(formatValue('reqps', rps), 'req/s');
      unit = `req/s · ${TEN_SECONDS}`;
      context = 'sem sondas';
      help =
        'Requisições HTTP atendidas pela API, em média nos últimos 10 s, sem sondas: exclui /metrics, /healthz, /readyz e /stream. Sem limiar.';
      break;
    }
    case 'sse-lag-p95': {
      const samples = v?.lagSamples ?? null;
      if (samples === null || samples === 0) {
        waiting = 'sem eventos';
      } else if (samples < MIN_QUANTILE_SAMPLES) {
        waiting = 'amostra insuficiente';
      } else {
        formatted = formatValue('seconds', v?.sseLagP95 ?? null);
      }
      unit = `${formatted.unit === '' ? 'ms' : formatted.unit} · p95`;
      context = `${MINUTE} · SLO < 50 ms`;
      help = join(
        samples === null ? undefined : `${fmtCount(samples)} amostras na janela de ${MINUTE}.`,
        'Tempo entre o PUBLISH no Redis e o frame escrito no socket do cliente (histograma sse_event_lag_seconds), medido no servidor. Não inclui rede nem navegador: a entrega medida no cliente fica nas telas Polling e Eventos.',
        `Quantil de ao menos ${MIN_QUANTILE_SAMPLES} amostras na janela de ${MINUTE}; abaixo disso aparece "amostra insuficiente".`,
        limitText(id),
      );
      break;
    }
    case 'error-rate': {
      const samples = v?.httpSamples ?? null;
      formatted = formatValue('percent', v?.httpErrorPct ?? null);
      if (formatted.value === NO_DATA) waiting = 'sem requisições';
      unit = `% · ${MINUTE}`;
      context = 'SLO < 0,1 %';
      help = join(
        samples === null ? undefined : `${fmtCount(samples)} respostas na janela de ${MINUTE}.`,
        `Respostas com status 5xx sobre o total, na janela de ${MINUTE}, sem sondas e sem /stream.`,
        limitText(id),
      );
      break;
    }
    case 'sse-clients': {
      formatted = formatValue('count', v?.sseClients ?? null);
      unit = 'conexões';
      const max = v?.sseMax;
      context =
        max === null || max === undefined
          ? 'capacidade desconhecida'
          : `${formatValue('percent', v?.sseClientsPct ?? null).text} de ${fmtCount(max)}`;
      help = join(
        max === null || max === undefined
          ? 'Capacidade desconhecida.'
          : `Conexões abertas de ${fmtCount(max)} possíveis.`,
        limitText(id),
      );
      meter = {
        percent: v?.sseClientsPct ?? null,
        limit: THRESHOLDS.sseCapacityPct.attentionAbove,
        label: 'Conexões SSE em uso',
        valueText: `${fmtCount(v?.sseClients)} de ${fmtCount(max)} conexões`,
        testId: 'gauge-sse-clients',
      };
      break;
    }
    case 'fanout': {
      const ratio = v?.eventsFanout ?? null;
      const gap = v?.eventsGap ?? null;
      if (ratio === null) waiting = 'sem eventos';
      else
        formatted = {
          value: new Intl.NumberFormat('pt-BR', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }).format(ratio),
          unit: '',
          text: '',
        };
      unit = 'frames/evento';
      context =
        gap === null
          ? undefined
          : gap > THRESHOLDS.eventsGap.attentionAbove
            ? `faltam ${fmtCount(gap)} recebidos`
            : gap < 0
              ? 'recebidos a mais'
              : 'publicado = recebido';
      help = join(
        `Frames SSE enviados por evento recebido do Redis, na janela de ${MINUTE}: com N clientes conectados o esperado é N. Integridade: o que a API publica tem de ser o que ela recebe de volta; um recebido acima do publicado vem de outro publicador e não é perda.`,
        limitText(id),
      );
      break;
    }
    case 'cpu': {
      formatted = formatValue('percent', v?.cpuPct ?? null);
      unit = '% · núcleo';
      context = 'custo deslocado';
      help =
        'Tempo de CPU do processo da API, em % de um núcleo. No modo eventos o custo sai do banco e vai para a API: a CPU da API sobe enquanto a do banco cai (ver a referência do benchmark).';
      break;
    }
  }

  const empty = formatted.value === NO_DATA || formatted.value === '';
  if (empty && waiting === undefined && restarted) waiting = 'API reiniciada';
  const series = s.indicator === null || !s.spark ? null : seriesOf(view, s.indicator);
  const trend = s.indicator === null || !s.spark ? null : trendOf(seriesOf(points, s.indicator));

  return {
    id,
    label: s.label,
    value: empty ? NO_DATA : formatted.value,
    unit: empty ? '' : unit,
    noData: empty,
    waiting,
    stale,
    level,
    hasLimit: s.hasLimit,
    icon: s.icon,
    entity: id === 'sse-lag-p95' || id === 'sse-clients' || id === 'fanout' ? 'events' : null,
    context,
    help,
    trend,
    spark: series,
    sparkSlot: s.slot,
    meter,
  };
}

/** The view-models of every KPI, computing the states once. */
export function buildKpiViews(input: KpiInput): Record<KpiId, KpiView> {
  const levels = levelsFor(input.points);
  return Object.fromEntries(KPI_ORDER.map((id) => [id, buildKpiView(id, input, levels)])) as Record<
    KpiId,
    KpiView
  >;
}

// ---- the flow of one event ------------------------------------------------------------------

export interface FlowStep {
  id: 'post' | 'publish' | 'gateway' | 'sse';
  label: string;
  /** What the number counts, e.g. "escritas/s". */
  measure: string;
  value: string;
  unit: string;
  /** Extra text after the rate (the connected clients on the last step). */
  note: string | undefined;
}

/** POST to Postgres, Redis PUBLISH, the gateway subscription and the SSE frames, each with its rate (10 s window). */
export function buildFlow(points: readonly TelemetryPoint[]): FlowStep[] {
  const v = points[points.length - 1]?.v;
  const rate = (id: IndicatorId, unit: UnitKind): Formatted =>
    formatValue(unit, meanRecent(points, id, RATE_WINDOW_MS));
  const part = (f: Formatted): { value: string; unit: string } => ({
    value: f.value,
    unit: f.unit,
  });
  const writes = rate('dbWrites', 'qps');
  const published = rate('eventsPublished', 'evps');
  const received = rate('eventsReceived', 'evps');
  const sent = rate('eventsSent', 'evps');
  const clients = v?.sseClients ?? null;
  return [
    {
      id: 'post',
      label: 'POST → Postgres',
      measure: 'escritas',
      ...part(withUnit(writes, 'q/s')),
      note: undefined,
    },
    {
      id: 'publish',
      label: 'Redis PUBLISH',
      measure: 'publicados',
      ...part(withUnit(published, 'ev/s')),
      note: undefined,
    },
    {
      id: 'gateway',
      label: 'Gateway',
      measure: 'recebidos',
      ...part(withUnit(received, 'ev/s')),
      note: undefined,
    },
    {
      id: 'sse',
      label: 'SSE enviados',
      measure: 'frames',
      ...part(withUnit(sent, 'frames/s')),
      note:
        clients === null
          ? undefined
          : `${fmtCount(clients)} ${clients === 1 ? 'cliente' : 'clientes'}`,
    },
  ];
}

// ---- notices above the KPIs -------------------------------------------------------------------

/**
 * Information that is not an alert but must not be a silent gap: the API restarted, so counters and
 * rates start over. Looks at the points of the last minute.
 */
export function restartNotice(points: readonly TelemetryPoint[]): string | null {
  const last = points[points.length - 1];
  if (last === undefined) return null;
  const hit = [...points]
    .reverse()
    .find((p) => p.t > last.t - QUANTILE_WINDOW_MS && p.v.restarted === 1);
  if (hit === undefined) return null;
  const ago = Math.max(0, Math.round((last.t - hit.t) / 1000));
  return `API reiniciada há ${ago === 0 ? 'instantes' : `${ago} s`}: contadores e taxas recomeçaram.`;
}

// ---- detail tabs ------------------------------------------------------------------------------

export type { DetailTabId } from '../../domain/telemetryPrefs';

export const DETAIL_TABS: readonly { id: DetailTabId; label: string }[] = [
  { id: 'latency', label: 'Latência' },
  { id: 'errors', label: 'Erros' },
  { id: 'saturation', label: 'Saturação' },
  { id: 'events', label: 'Eventos' },
];

export interface DetailRow {
  id: string;
  label: string;
  value: string;
  /** Explanation shown as a tooltip. */
  hint?: string;
  level?: Level;
}

function quantile(
  value: number | null | undefined,
  samples: number | null | undefined,
): { text: string; insufficient: boolean } {
  if (
    samples === null ||
    samples === undefined ||
    samples === 0 ||
    value === null ||
    value === undefined
  ) {
    return { text: 'sem dados', insufficient: false };
  }
  if (samples < MIN_QUANTILE_SAMPLES) return { text: 'amostra insuficiente', insufficient: true };
  return { text: formatSeconds(value).text, insufficient: false };
}

/** SLO of the replay: reconnections served without a reset, from the since-start counters. */
export function replaySlo(replayed: number | null, reset: number | null): number | null {
  if (replayed === null || reset === null) return null;
  const total = replayed + reset;
  return total > 0 ? (replayed / total) * 100 : null;
}

/** Rows of the detail lists, per tab (the charts of each tab are drawn by the page). */
export function buildDetailRows(tab: DetailTabId, points: readonly TelemetryPoint[]): DetailRow[] {
  const v = points[points.length - 1]?.v;
  const levels = levelsFor(points);
  const count = (n: number | null | undefined): string => fmtCount(n);
  switch (tab) {
    case 'latency':
      return [
        {
          id: 'http-p50',
          label: 'HTTP p50 · 1 min',
          value: quantile(v?.httpP50, v?.httpSamples).text,
          hint: 'Mediana da duração das respostas HTTP da API.',
        },
        {
          id: 'http-p95',
          label: 'HTTP p95 · 1 min',
          value: quantile(v?.httpP95, v?.httpSamples).text,
          hint: 'Duração abaixo da qual ficam 95% das respostas HTTP.',
        },
        {
          id: 'db-p95',
          label: 'Banco p95 · 1 min',
          value: quantile(v?.dbP95, v?.dbSamples).text,
          hint: 'Duração das queries no Postgres (db_query_duration_seconds).',
        },
        {
          id: 'lag-p95',
          label: 'Lag no servidor p95 · 1 min',
          value: quantile(v?.sseLagP95, v?.lagSamples).text,
          hint: 'PUBLISH até o frame escrito no socket, medido no servidor.',
        },
      ];
    case 'errors':
      return [
        {
          id: 'error-rate',
          label: 'Respostas 5xx · 1 min',
          value: formatValue('percent', v?.httpErrorPct ?? null).text,
          level: levels['error-rate'],
        },
        {
          id: 'publish-errors',
          label: 'Erros de publicação · 1 min',
          value: count(sumRecent(points, 'publishErrorsDelta', 60_000)),
          hint: `Total desde o início da API: ${count(v?.publishErrorsTotal)}.`,
          level: levels['publish-errors'],
        },
        {
          id: 'dropped',
          label: 'Conexões derrubadas · 1 min',
          value: count(sumRecent(points, 'droppedDelta', 60_000)),
          hint: `Aumento no último minuto de conexões lentas ou com erro (o estado vem daqui; não há alerta correspondente em alerts.yml, é uma escolha de apresentação, como nos erros de publicação). Desde o início da API: lentas ${count(v?.droppedSlow)} · erro ${count(v?.droppedError)} · encerramento ${count(v?.droppedShutdown)} (os encerramentos são esperados e ficam fora do estado).`,
          level: levels['sse-dropped'],
        },
        {
          id: 'dropped-total',
          label: 'Lentas + erro · desde o início da API',
          value: count(
            v === undefined || (v.droppedSlow === null && v.droppedError === null)
              ? null
              : (v.droppedSlow ?? 0) + (v.droppedError ?? 0),
          ),
          hint: 'Total acumulado, só informativo: não define o estado da saúde (conta o último minuto).',
        },
        {
          id: 'rejected',
          label: 'Conexões recusadas (503) · 1 min',
          value: count(sumRecent(points, 'rejectedDelta', 60_000)),
          hint: 'Aumento no último minuto de conexões recusadas por capacidade (o estado vem daqui; não há alerta correspondente em alerts.yml, é uma escolha de apresentação, como nos erros de publicação).',
          level: levels['sse-rejected'],
        },
        {
          id: 'rejected-total',
          label: 'Recusadas · desde o início da API',
          value: count(v?.rejectedTotal),
          hint: 'Total acumulado, só informativo: não define o estado da saúde (conta o último minuto).',
        },
      ];
    case 'saturation':
      return [
        {
          id: 'replay-fill',
          label: 'Buffer de replay',
          value: `${count(v?.replaySize)} de ${count(v?.replayMax)} (${formatValue('percent', v?.replayFillPct ?? null).text})`,
          hint: `Menor id ainda reenviável sem reset (piso de cobertura): ${count(v?.replayFloor)}. Atenção acima de ${THRESHOLDS.replayFillPct.attentionAbove} % (regra de alerta).`,
          level: levels['replay-fill'],
        },
        {
          id: 'pool',
          label: 'Pool do banco',
          value: `${count(v?.poolTotal)} conexões · ${count(v?.poolIdle)} ociosas · ${count(v?.poolWaiting)} esperando`,
          hint: 'Atenção quando houver requisição esperando conexão (regra de alerta DbPoolWaiting).',
          level: levels['pool-waiting'],
        },
        {
          id: 'memory',
          label: 'Memória residente',
          value: formatValue('bytes', v?.memBytes ?? null).text,
          hint: 'Memória física usada pelo processo da API.',
        },
      ];
    case 'events': {
      const slo = replaySlo(v?.replayReplayed ?? null, v?.replayReset ?? null);
      return [
        {
          id: 'published',
          label: 'Publicados no Redis',
          value: formatValue('evps', meanRecent(points, 'eventsPublished', RATE_WINDOW_MS)).text,
        },
        {
          id: 'received',
          label: 'Recebidos pelo gateway',
          value: formatValue('evps', meanRecent(points, 'eventsReceived', RATE_WINDOW_MS)).text,
        },
        {
          id: 'sent',
          label: 'Frames enviados',
          value: formatValue('evps', meanRecent(points, 'eventsSent', RATE_WINDOW_MS)).text.replace(
            'eventos/s',
            'frames/s',
          ),
        },
        {
          id: 'replay-slo',
          label: 'Replay sem reset',
          value: slo === null ? 'sem reconexões' : formatValue('percent', slo).text,
          hint: 'replayed ÷ (replayed + reset) de sse_replay_requests_total, desde o início da API.',
        },
      ];
    }
  }
}

// ---- freshness and API sentences --------------------------------------------------------------

export interface FreshnessInput {
  state: CollectionState;
  paused: boolean;
  ageMs: number | null;
  error: string | null;
}

/** The sentence beside the controls: how old the last reading is, and whether the collection is failing. */
export function describeFreshness(input: FreshnessInput): { text: string; healthy: boolean } {
  const { state, paused, ageMs, error } = input;
  const base =
    state === 'connecting'
      ? 'Aguardando a primeira coleta…'
      : paused
        ? 'Coleta pausada'
        : ageMs === null
          ? 'Sem coleta'
          : `Última coleta há ${formatAge(ageMs)}`;
  const failing = state === 'stale' || state === 'error';
  return {
    text: failing ? `${base} · falha na coleta (${error ?? 'erro'}), tentando de novo` : base,
    healthy: state === 'ok' || paused,
  };
}

export interface ApiStatusView {
  level: Level;
  label: string;
}

/** The API state shown in the shell, derived from the state of the /metrics collection. */
export function collectionApiStatus(state: CollectionState, paused: boolean): ApiStatusView {
  if (paused) return { level: 'unknown', label: 'Coleta pausada' };
  switch (state) {
    case 'ok':
      return { level: 'ok', label: 'API respondendo' };
    case 'stale':
      return { level: 'attention', label: 'API lenta' };
    case 'error':
      return { level: 'critical', label: 'API sem resposta' };
    default:
      return { level: 'unknown', label: 'Conectando à API' };
  }
}
