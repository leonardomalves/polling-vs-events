/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        thresholds.ts
 * @description Single module with the attention/critical limits (mirroring infra/prometheus/alerts.yml and docs/06 SLOs) and the health rollup.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { MIN_QUANTILE_SAMPLES, sumRecent, type TelemetryPoint } from './telemetry';

export type Level = 'ok' | 'attention' | 'critical' | 'unknown';

/** Where a limit comes from: an alert rule, a documented SLO, or a choice made for the presentation. */
export type LimitOrigin = 'alerts.yml' | 'slo' | 'presentation';

export interface Threshold {
  /** Attention when the value is strictly above this. */
  attentionAbove?: number;
  /** Critical when the value is at or above this. */
  criticalAtOrAbove?: number;
  /** Where the attention limit comes from. */
  origin: LimitOrigin;
  /** Where the critical limit comes from, when there is one. */
  criticalOrigin?: LimitOrigin;
  /** Where the limit comes from, in words. */
  source: string;
}

/**
 * Every limit of the dashboard. Values mirror the alert rules (severity warning = attention); the
 * critical limits are the dashboard's own, each tied to a documented objective.
 */
export const THRESHOLDS = {
  /** alerts.yml SseCapacityNearLimit: sse_clients_connected / sse_max_connections > 0.9. */
  sseCapacityPct: {
    attentionAbove: 90,
    criticalAtOrAbove: 100,
    origin: 'alerts.yml',
    criticalOrigin: 'presentation',
    source: 'alerts.yml SseCapacityNearLimit (> 90%); at 100% new connections get 503',
  },
  /** alerts.yml ReplayBufferNearCapacity: sse_replay_buffer_size / sse_replay_max_events > 0.9. */
  replayFillPct: {
    attentionAbove: 90,
    origin: 'alerts.yml',
    source: 'alerts.yml ReplayBufferNearCapacity (> 90%)',
  },
  /** alerts.yml DbPoolWaiting: db_pool_connections{state="waiting"} > 0. */
  poolWaiting: {
    attentionAbove: 0,
    origin: 'alerts.yml',
    source: 'alerts.yml DbPoolWaiting (> 0)',
  },
  /** alerts.yml PublishErrors: increase(events_published_total{result="error"}[1m]) > 0. */
  publishErrorsLastMinute: {
    attentionAbove: 0,
    origin: 'alerts.yml',
    source: 'alerts.yml PublishErrors (increase over 1 minute > 0)',
  },
  /**
   * Connections dropped (slow or error) in the last minute. There is NO matching rule in alerts.yml: it is a
   * presentation choice that follows the pattern of PublishErrors (increase over 1 minute > 0). The totals
   * since the API started stay informative only (details tab "Erros"), never a state.
   */
  sseDroppedLastMinute: {
    attentionAbove: 0,
    origin: 'presentation',
    source:
      'presentation choice (no alert in alerts.yml), same pattern as PublishErrors: increase over 1 minute > 0',
  },
  /**
   * Connections refused for capacity (503) in the last minute. Like the drops, there is NO matching rule in
   * alerts.yml: a presentation choice that follows the pattern of PublishErrors (increase over 1 minute > 0).
   * The total since the API started is informative only.
   */
  sseRejectedLastMinute: {
    attentionAbove: 0,
    origin: 'presentation',
    source:
      'presentation choice (no alert in alerts.yml), same pattern as PublishErrors: increase over 1 minute > 0',
  },
  /** docs/06 SLO-04: 5xx rate below 0.1%; the critical limit (1%) is a dashboard choice. */
  httpErrorPct: {
    attentionAbove: 0.1,
    criticalAtOrAbove: 1,
    origin: 'slo',
    criticalOrigin: 'presentation',
    source: 'docs/06 SLO-04 (< 0.1%); critical at 1% is a dashboard choice',
  },
  /** docs/06 SLO-01b (server lag p95 < 50 ms) and SLO-01 (delivery p95 < 200 ms), in seconds. */
  sseLagP95Seconds: {
    attentionAbove: 0.05,
    criticalAtOrAbove: 0.2,
    origin: 'slo',
    criticalOrigin: 'slo',
    source: 'docs/06 SLO-01b (< 50 ms) and SLO-01 (< 200 ms)',
  },
  /**
   * Published minus received events over the 1 minute window: more than this many missing means loss.
   * A presentation choice (one event may be in flight between the two counters).
   */
  eventsGap: {
    attentionAbove: 1,
    origin: 'presentation',
    source:
      'presentation choice: published and received must match; one in-flight event is tolerated',
  },
  /** alerts.yml ApiDown: no scrape for 30 s; the dashboard flags it after 3 missed intervals. */
  staleAfterIntervals: 3,
  staleMinimumMs: 5000,
  apiDownMs: 30_000,
} as const;

export const LEVEL_LABEL: Record<Level, string> = {
  ok: 'Normal',
  attention: 'Atenção',
  critical: 'Crítico',
  unknown: 'Sem dados',
};

export function evaluate(value: number | null, limit: Threshold): Level {
  if (value === null || Number.isNaN(value)) return 'unknown';
  if (limit.criticalAtOrAbove !== undefined && value >= limit.criticalAtOrAbove) return 'critical';
  if (limit.attentionAbove !== undefined && value > limit.attentionAbove) return 'attention';
  return 'ok';
}

/** Ids of the stat tiles (also the data-testid suffix). */
export type StatId =
  | 'http-rps'
  | 'http-p50'
  | 'http-p95'
  | 'db-reads'
  | 'db-writes'
  | 'db-p95'
  | 'events-published'
  | 'events-received'
  | 'events-sent'
  | 'sse-lag-p95'
  | 'fanout'
  | 'error-rate'
  | 'publish-errors'
  | 'sse-dropped'
  | 'sse-rejected'
  | 'sse-clients'
  | 'replay-fill'
  | 'replay-floor'
  | 'pool-waiting'
  | 'cpu'
  | 'memory';

/** Level of each tile that has a limit; tiles without a limit are "ok" when they have a value. */
export function levelsFor(points: readonly TelemetryPoint[]): Record<StatId, Level> {
  const last = points[points.length - 1];
  const v = last?.v;
  const plain = (x: number | null | undefined): Level =>
    x === null || x === undefined ? 'unknown' : 'ok';
  const errorsMinute = sumRecent(points, 'publishErrorsDelta', 60_000);
  const droppedMinute = sumRecent(points, 'droppedDelta', 60_000);
  const rejectedMinute = sumRecent(points, 'rejectedDelta', 60_000);
  return {
    'http-rps': plain(v?.httpRps),
    'http-p50': plain(v?.httpP50),
    'http-p95': plain(v?.httpP95),
    'db-reads': plain(v?.dbReads),
    'db-writes': plain(v?.dbWrites),
    'db-p95': plain(v?.dbP95),
    'events-published': plain(v?.eventsPublished),
    'events-received': plain(v?.eventsReceived),
    'events-sent': plain(v?.eventsSent),
    // a quantile of fewer than MIN_QUANTILE_SAMPLES observations is noise: no state, never a false alarm
    'sse-lag-p95':
      (v?.lagSamples ?? 0) < MIN_QUANTILE_SAMPLES
        ? 'unknown'
        : evaluate(v?.sseLagP95 ?? null, THRESHOLDS.sseLagP95Seconds),
    fanout: evaluate(v?.eventsGap ?? null, THRESHOLDS.eventsGap),
    'error-rate': evaluate(v?.httpErrorPct ?? null, THRESHOLDS.httpErrorPct),
    'publish-errors': evaluate(errorsMinute, THRESHOLDS.publishErrorsLastMinute),
    // drops and rejections: the increase of the last minute; the total since the API started never decides a state
    'sse-dropped': evaluate(droppedMinute, THRESHOLDS.sseDroppedLastMinute),
    'sse-rejected': evaluate(rejectedMinute, THRESHOLDS.sseRejectedLastMinute),
    'sse-clients': evaluate(v?.sseClientsPct ?? null, THRESHOLDS.sseCapacityPct),
    'replay-fill': evaluate(v?.replayFillPct ?? null, THRESHOLDS.replayFillPct),
    'replay-floor': plain(v?.replayFloor),
    'pool-waiting': evaluate(v?.poolWaiting ?? null, THRESHOLDS.poolWaiting),
    cpu: plain(v?.cpuPct),
    memory: plain(v?.memBytes),
  };
}

export type CollectionState = 'connecting' | 'ok' | 'stale' | 'error';
export type Health = 'ok' | 'degraded' | 'no-data';

export interface HealthSummary {
  health: Health;
  label: string;
  /** Short reasons, most severe first (empty when everything is normal). */
  reasons: string[];
}

export interface HealthInput {
  points: readonly TelemetryPoint[];
  collection: CollectionState;
  /** Age of the newest successful scrape in ms (null when there is none). */
  ageMs: number | null;
  intervalMs: number;
}

export function isFresh(ageMs: number | null, intervalMs: number): boolean {
  if (ageMs === null) return false;
  const limit = Math.max(THRESHOLDS.staleMinimumMs, THRESHOLDS.staleAfterIntervals * intervalMs);
  return ageMs <= limit;
}

const STAT_NAME: Partial<Record<StatId, string>> = {
  'sse-lag-p95': 'lag no servidor',
  fanout: 'integridade dos eventos (publicados × recebidos)',
  'error-rate': 'taxa de erros 5xx',
  'publish-errors': 'erros de publicação',
  'sse-dropped': 'conexões SSE derrubadas',
  'sse-rejected': 'conexões SSE recusadas',
  'sse-clients': 'capacidade de conexões SSE',
  'replay-fill': 'buffer de replay',
  'pool-waiting': 'espera no pool do banco',
};

export function summarizeHealth(input: HealthInput): HealthSummary {
  const { points, collection, ageMs, intervalMs } = input;
  if (points.length === 0 || collection === 'connecting') {
    return { health: 'no-data', label: 'Sem dados', reasons: ['Aguardando a primeira coleta.'] };
  }
  if (collection === 'error' || collection === 'stale' || !isFresh(ageMs, intervalMs)) {
    const down = ageMs !== null && ageMs >= THRESHOLDS.apiDownMs;
    return {
      health: 'no-data',
      label: 'Sem dados',
      reasons: [
        down
          ? 'API sem coleta há mais de 30 s (alerta ApiDown).'
          : 'A última coleta falhou ou está atrasada.',
      ],
    };
  }
  const reasons: string[] = [];
  const levels = levelsFor(points);
  const ordered = (Object.keys(levels) as StatId[]).sort(
    (a, b) => Number(levels[b] === 'critical') - Number(levels[a] === 'critical'),
  );
  for (const id of ordered) {
    const name = STAT_NAME[id];
    const level = levels[id];
    if (name !== undefined && (level === 'attention' || level === 'critical')) {
      reasons.push(`${name}: ${LEVEL_LABEL[level].toLowerCase()}.`);
    }
  }
  const last = points[points.length - 1];
  if (last?.v.subscriberUp === 0) {
    reasons.unshift('Assinatura do Redis desconectada: eventos podem não chegar.');
  }
  if (reasons.length > 0) return { health: 'degraded', label: 'Degradado', reasons };
  return { health: 'ok', label: 'Operacional', reasons: [] };
}
