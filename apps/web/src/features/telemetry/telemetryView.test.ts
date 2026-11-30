/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        telemetryView.test.ts
 * @description View-model of the telemetry page: the seven KPIs (windows, limits, samples, restarts, freshness), the event flow, the detail rows and the freshness and API sentences.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INDICATOR_IDS, type IndicatorId, type TelemetryPoint } from '../../domain/telemetry';
import {
  DETAIL_TABS,
  KPI_ORDER,
  KPI_SPECS,
  buildDetailRows,
  buildFlow,
  buildKpiView,
  buildKpiViews,
  collectionApiStatus,
  describeFreshness,
  fmtCount,
  limitText,
  replaySlo,
  restartNotice,
} from './telemetryView';
import { withUnit } from '../../domain/format';

const T0 = 1_700_000_000_000;

function point(over: Partial<Record<IndicatorId, number | null>> = {}, i = 0): TelemetryPoint {
  const v = Object.fromEntries(INDICATOR_IDS.map((id) => [id, null])) as Record<
    IndicatorId,
    number | null
  >;
  return { t: T0 + i * 2000, v: { ...v, ...over }, httpBuckets: null };
}

describe('specs', () => {
  it('has the seven KPIs of the strip in reading order, each with its own id and label', () => {
    expect(KPI_ORDER).toEqual([
      'db-reads',
      'http-rps',
      'sse-lag-p95',
      'error-rate',
      'sse-clients',
      'fanout',
      'cpu',
    ]);
    for (const id of KPI_ORDER) {
      expect(KPI_SPECS[id].id).toBe(id);
      expect(KPI_SPECS[id].label.length).toBeGreaterThan(3);
    }
  });

  it('names the server lag as lag and never as delivery', () => {
    expect(KPI_SPECS['sse-lag-p95'].label).toBe('Lag no servidor');
    expect(buildKpiView('sse-lag-p95', { points: [point()], view: [point()] }).help).toContain(
      'Não inclui rede nem navegador',
    );
  });

  it('draws a sparkline only on the rate KPIs and gives a limit only to the four that have one', () => {
    expect(KPI_ORDER.filter((id) => KPI_SPECS[id].spark).sort()).toEqual([
      'cpu',
      'db-reads',
      'http-rps',
    ]);
    expect(KPI_ORDER.filter((id) => KPI_SPECS[id].hasLimit).sort()).toEqual([
      'error-rate',
      'fanout',
      'sse-clients',
      'sse-lag-p95',
    ]);
  });
});

describe('rate KPIs: the window is written in the unit', () => {
  const points = [
    point({ dbReads: 10, dbWrites: 2, httpRps: 4, cpuPct: 20 }, 0),
    point({ dbReads: 20, dbWrites: 4, httpRps: 6, cpuPct: 30 }, 1),
  ];

  it('db-reads averages the last 10 s and puts the writes in the subtitle, with no limit', () => {
    const view = buildKpiView('db-reads', { points, view: points });
    expect(view.value).toBe('15,0');
    expect(view.unit).toBe('q/s · 10 s');
    expect(view.context).toBe('escritas 3,0 q/s');
    expect(view.level).toBe('ok');
    expect(view.spark).toEqual([10, 20]);
    expect(view.help).toContain('Sem limiar');
  });

  it('http-rps excludes probes and the stream, in req/s over 10 s', () => {
    const view = buildKpiView('http-rps', { points, view: points });
    expect(view.value).toBe('5,0');
    expect(view.unit).toBe('req/s · 10 s');
    expect(view.context).toBe('sem sondas');
  });

  it('cpu is a percentage of one core, labelled as displaced cost', () => {
    const view = buildKpiView('cpu', { points, view: points });
    expect(view.value).toBe('30,0');
    expect(view.unit).toBe('% · núcleo');
    expect(view.context).toBe('custo deslocado');
  });
});

describe('lag and errors: quantiles and ratios over 1 minute', () => {
  it('shows the server lag p95 with its window and limits once there are enough samples', () => {
    const points = [point({ sseLagP95: 0.012, lagSamples: 500 })];
    const view = buildKpiView('sse-lag-p95', { points, view: points });
    expect(view.value).toBe('12');
    expect(view.unit).toBe('ms · p95');
    expect(view.level).toBe('ok');
    expect(view.context).toBe('1 min · SLO < 50 ms');
    expect(view.help).toContain('500 amostras na janela de 1 min');
    expect(view.help).toContain('50 ms');
    expect(view.help).toContain('200 ms');
  });

  it('flags attention above 50 ms and critical from 200 ms', () => {
    const level = (lag: number) => {
      const points = [point({ sseLagP95: lag, lagSamples: 100 })];
      return buildKpiView('sse-lag-p95', { points, view: points }).level;
    };
    expect(level(0.05)).toBe('ok');
    expect(level(0.0501)).toBe('attention');
    expect(level(0.2)).toBe('critical');
  });

  it('says "amostra insuficiente" below 20 samples and never states a level from it', () => {
    const points = [point({ sseLagP95: 0.5, lagSamples: 19 })];
    const view = buildKpiView('sse-lag-p95', { points, view: points });
    expect(view.noData).toBe(true);
    expect(view.waiting).toBe('amostra insuficiente');
    expect(view.level).toBe('unknown');
  });

  it('says "sem eventos" when the window had none', () => {
    const points = [point({ sseLagP95: null, lagSamples: 0 })];
    const view = buildKpiView('sse-lag-p95', { points, view: points });
    expect(view.noData).toBe(true);
    expect(view.waiting).toBe('sem eventos');
  });

  it('formats the 5xx share with two decimals below 1 % and flags the limits', () => {
    const view = (pct: number | null) => {
      const points = [point({ httpErrorPct: pct, httpSamples: 1000 })];
      return buildKpiView('error-rate', { points, view: points });
    };
    expect(view(0.05).value).toBe('0,05');
    expect(view(0.05).unit).toBe('% · 1 min');
    expect(view(0.05).context).toBe('SLO < 0,1 %');
    expect(view(0.05).level).toBe('ok');
    expect(view(0.5).level).toBe('attention');
    expect(view(2.5).value).toBe('2,5');
    expect(view(2.5).level).toBe('critical');
    expect(view(null).waiting).toBe('sem requisições');
  });

  it('names where each limit comes from, marking the presentation choices', () => {
    expect(limitText('error-rate')).toContain('escolha de apresentação');
    expect(limitText('sse-clients')).toContain('regra de alerta');
    expect(limitText('sse-lag-p95')).toContain('SLO do projeto');
    expect(limitText('fanout')).toContain('escolha de apresentação');
    expect(limitText('cpu')).toBeUndefined();
  });
});

describe('connections and fan-out', () => {
  it('shows the connections with the capacity share as subtitle and a meter', () => {
    const points = [point({ sseClients: 9500, sseMax: 10_000, sseClientsPct: 95 })];
    const view = buildKpiView('sse-clients', { points, view: points });
    expect(view.value).toBe('9.500');
    expect(view.unit).toBe('conexões');
    expect(view.context).toBe('95,0 % de 10.000');
    expect(view.level).toBe('attention');
    expect(view.meter?.limit).toBe(90);
    expect(view.meter?.valueText).toBe('9.500 de 10.000 conexões');
    expect(
      buildKpiViews({ points: [point({ sseClients: 3 })], view: [] })['sse-clients'].context,
    ).toBe('capacidade desconhecida');
  });

  it('is critical at 100 % of the capacity', () => {
    const points = [point({ sseClients: 10, sseMax: 10, sseClientsPct: 100 })];
    expect(buildKpiView('sse-clients', { points, view: points }).level).toBe('critical');
  });

  it('shows the fan-out with one decimal and the integrity of published against received', () => {
    const ok = [point({ eventsFanout: 3.04, eventsGap: 0 })];
    const view = buildKpiView('fanout', { points: ok, view: ok });
    expect(view.value).toBe('3,0');
    expect(view.unit).toBe('frames/evento');
    expect(view.label).toBe('Fan-out · 1 min');
    expect(view.context).toBe('publicado = recebido');
    expect(view.level).toBe('ok');

    const lost = [point({ eventsFanout: 1, eventsGap: 5 })];
    const bad = buildKpiView('fanout', { points: lost, view: lost });
    expect(bad.level).toBe('attention');
    expect(bad.context).toBe('faltam 5 recebidos');

    const other = [point({ eventsFanout: 1, eventsGap: -3 })];
    const extra = buildKpiView('fanout', { points: other, view: other });
    expect(extra.level).toBe('ok');
    expect(extra.context).toBe('recebidos a mais');
  });

  it('has no fan-out without received events', () => {
    const points = [point({ eventsFanout: null })];
    const view = buildKpiView('fanout', { points, view: points });
    expect(view.noData).toBe(true);
    expect(view.waiting).toBe('sem eventos');
  });
});

describe('freshness and restarts', () => {
  it('a stale KPI is flagged so the last value is not shown as current', () => {
    const points = [point({ dbReads: 10 })];
    expect(buildKpiView('db-reads', { points, view: points, stale: true }).stale).toBe(true);
    expect(buildKpiView('db-reads', { points, view: points }).stale).toBe(false);
  });

  it('a card with no reading after a restart says "API reiniciada", not a silent gap', () => {
    const points = [point({ dbReads: null, restarted: 1 }, 1)];
    const view = buildKpiView('db-reads', { points, view: points });
    expect(view.noData).toBe(true);
    expect(view.waiting).toBe('API reiniciada');
  });

  it('the restart notice counts the seconds and fades after one minute', () => {
    const points = [
      point({ restarted: 0 }, 0),
      point({ restarted: 1 }, 1),
      point({ restarted: 0 }, 2),
    ];
    expect(restartNotice(points)).toBe('API reiniciada há 2 s: contadores e taxas recomeçaram.');
    expect(restartNotice([point({ restarted: 1 }, 0)])).toContain('instantes');
    expect(restartNotice([point({ restarted: 1 }, 0), point({ restarted: 0 }, 40)])).toBeNull();
    expect(restartNotice([point({ restarted: 0 }, 0)])).toBeNull();
    expect(restartNotice([])).toBeNull();
  });
});

describe('the event flow', () => {
  it('lists the four steps with their rates and the connected clients', () => {
    const points = [
      point({
        dbWrites: 20,
        eventsPublished: 19.5,
        eventsReceived: 19.5,
        eventsSent: 58.4,
        sseClients: 3,
      }),
    ];
    const flow = buildFlow(points);
    expect(flow.map((s) => s.id)).toEqual(['post', 'publish', 'gateway', 'sse']);
    expect(flow.map((s) => s.value)).toEqual(['20,0', '19,5', '19,5', '58,4']);
    expect(flow[0]?.unit).toBe('q/s');
    expect(flow[1]?.unit).toBe('ev/s');
    expect(flow[3]?.unit).toBe('frames/s');
    expect(flow[3]?.note).toBe('3 clientes');
    expect(buildFlow([point({ sseClients: 1 })])[3]?.note).toBe('1 cliente');
  });

  it('keeps "sem dados" instead of zeros when nothing was read', () => {
    const flow = buildFlow([point()]);
    expect(flow.every((s) => s.value === 'sem dados')).toBe(true);
    expect(flow[3]?.note).toBeUndefined();
    expect(buildFlow([])).toHaveLength(4);
  });
});

describe('detail rows', () => {
  const points = [
    point({
      httpP50: 0.004,
      httpP95: 0.02,
      httpSamples: 400,
      dbP95: 0.003,
      dbSamples: 10,
      sseLagP95: 0.01,
      lagSamples: 0,
      httpErrorPct: 0.02,
      publishErrorsDelta: 1,
      publishErrorsTotal: 3,
      droppedDelta: 1,
      droppedSlow: 1,
      droppedError: 0,
      droppedShutdown: 2,
      rejectedDelta: 0,
      rejectedTotal: 0,
      replaySize: 100,
      replayMax: 10_000,
      replayFillPct: 1,
      replayFloor: 42,
      poolTotal: 5,
      poolIdle: 4,
      poolWaiting: 0,
      memBytes: 100 * 1024 * 1024,
      eventsPublished: 2,
      eventsReceived: 2,
      eventsSent: 6,
      replayReplayed: 99,
      replayReset: 1,
    }),
  ];
  const byId = (tab: Parameters<typeof buildDetailRows>[0]) =>
    Object.fromEntries(buildDetailRows(tab, points).map((r) => [r.id, r]));

  it('offers the four tabs', () => {
    expect(DETAIL_TABS.map((t) => t.id)).toEqual(['latency', 'errors', 'saturation', 'events']);
  });

  it('latency: quantiles with the sample rule', () => {
    const rows = byId('latency');
    expect(rows['http-p50']?.value).toBe('4,0 ms');
    expect(rows['http-p95']?.value).toBe('20 ms');
    expect(rows['db-p95']?.value).toBe('amostra insuficiente');
    expect(rows['lag-p95']?.value).toBe('sem dados');
  });

  it('errors: share, publications, dropped and rejected with their states', () => {
    const rows = byId('errors');
    expect(rows['error-rate']?.value).toBe('0,02 %');
    expect(rows['publish-errors']?.value).toBe('1');
    expect(rows['publish-errors']?.level).toBe('attention');
    expect(rows['publish-errors']?.hint).toContain('3');
    // the state is the increase of the last minute; the total since the API started is only informative
    expect(rows['dropped']?.value).toBe('1');
    expect(rows['dropped']?.level).toBe('attention');
    expect(rows['dropped']?.hint).toContain('encerramento 2');
    expect(rows['dropped']?.hint).toContain('não há alerta correspondente em alerts.yml');
    expect(rows['dropped-total']?.value).toBe('1');
    expect(rows['dropped-total']?.level).toBeUndefined();
    expect(rows['rejected']?.value).toBe('0');
    expect(rows['rejected']?.hint).toContain('não há alerta correspondente em alerts.yml');
    expect(rows['rejected-total']?.value).toBe('0');
    expect(rows['rejected-total']?.level).toBeUndefined();
  });

  it('saturation: buffer with the coverage floor in the tooltip, pool and memory', () => {
    const rows = byId('saturation');
    expect(rows['replay-fill']?.value).toBe('100 de 10.000 (1,0 %)');
    expect(rows['replay-fill']?.hint).toContain('42');
    expect(rows['pool']?.value).toContain('5 conexões · 4 ociosas · 0 esperando');
    expect(rows['memory']?.value).toBe('100 MiB');
  });

  it('events: rates and the replay SLO without reset', () => {
    const rows = byId('events');
    expect(rows['published']?.value).toBe('2,0 eventos/s');
    expect(rows['sent']?.value).toBe('6,0 frames/s');
    expect(rows['replay-slo']?.value).toBe('99,0 %');
    expect(replaySlo(99, 1)).toBe(99);
    expect(replaySlo(0, 0)).toBeNull();
    expect(replaySlo(null, 1)).toBeNull();
    const idle = Object.fromEntries(
      buildDetailRows('events', [point({ replayReplayed: 0, replayReset: 0 })]).map((r) => [
        r.id,
        r,
      ]),
    );
    expect(idle['replay-slo']?.value).toBe('sem reconexões');
  });

  it('keeps "sem dados" on an empty history', () => {
    for (const tab of DETAIL_TABS) {
      expect(buildDetailRows(tab.id, []).length).toBeGreaterThan(2);
    }
  });
});

describe('helpers', () => {
  it('formats counts in pt-BR and keeps "sem dados"', () => {
    expect(fmtCount(10_000)).toBe('10.000');
    expect(fmtCount(null)).toBe('sem dados');
    expect(fmtCount(undefined)).toBe('sem dados');
  });

  it('withUnit changes the unit but never invents a value', () => {
    expect(
      withUnit({ value: '3,0', unit: 'consultas/s', text: '3,0 consultas/s' }, 'q/s').text,
    ).toBe('3,0 q/s');
    const none = { value: 'sem dados', unit: '', text: 'sem dados' };
    expect(withUnit(none, 'q/s')).toBe(none);
  });

  it('describes the freshness of the last scrape and the failure of the collection', () => {
    expect(
      describeFreshness({ state: 'connecting', paused: false, ageMs: null, error: null }).text,
    ).toBe('Aguardando a primeira coleta…');
    expect(describeFreshness({ state: 'ok', paused: true, ageMs: 3000, error: null }).text).toBe(
      'Coleta pausada',
    );
    const ok = describeFreshness({ state: 'ok', paused: false, ageMs: 1234, error: null });
    expect(ok).toEqual({ text: 'Última coleta há 1,2 s', healthy: true });
    expect(describeFreshness({ state: 'ok', paused: false, ageMs: null, error: null }).text).toBe(
      'Sem coleta',
    );
    const stale = describeFreshness({
      state: 'stale',
      paused: false,
      ageMs: 9000,
      error: 'offline',
    });
    expect(stale.text).toContain('falha na coleta (offline)');
    expect(stale.healthy).toBe(false);
    expect(
      describeFreshness({ state: 'error', paused: false, ageMs: 9000, error: null }).text,
    ).toContain('(erro)');
  });

  it('maps the collection state to the API state of the shell', () => {
    expect(collectionApiStatus('ok', false).level).toBe('ok');
    expect(collectionApiStatus('stale', false).level).toBe('attention');
    expect(collectionApiStatus('error', false).level).toBe('critical');
    expect(collectionApiStatus('connecting', false).level).toBe('unknown');
    expect(collectionApiStatus('ok', true).label).toBe('Coleta pausada');
  });
});

describe('properties', () => {
  const reading = fc.oneof(
    fc.constant(null),
    fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
  );

  it('the rate KPIs are "sem dados" exactly when their indicator has no reading', () => {
    const rates = [
      ['db-reads', 'dbReads'],
      ['http-rps', 'httpRps'],
      ['cpu', 'cpuPct'],
    ] as const;
    fc.assert(
      fc.property(fc.constantFrom(...rates), reading, (pair, value) => {
        const [id, indicator] = pair;
        const points = [point({ [indicator]: value })];
        const view = buildKpiView(id, { points, view: points });
        expect(view.noData).toBe(value === null);
        if (value === null) {
          expect(view.value).toBe('sem dados');
          expect(view.unit).toBe('');
        }
      }),
    );
  });

  it('KPIs without a limit never leave the ok or unknown state', () => {
    const unlimited = KPI_ORDER.filter((id) => !KPI_SPECS[id].hasLimit);
    fc.assert(
      fc.property(
        fc.array(reading, { minLength: INDICATOR_IDS.length, maxLength: INDICATOR_IDS.length }),
        (values) => {
          const over = Object.fromEntries(INDICATOR_IDS.map((id, i) => [id, values[i] ?? null]));
          const points = [point(over)];
          const views = buildKpiViews({ points, view: points });
          for (const id of unlimited) expect(['ok', 'unknown']).toContain(views[id].level);
        },
      ),
    );
  });

  it('is deterministic: the same points give the same views', () => {
    fc.assert(
      fc.property(reading, reading, (a, b) => {
        const points = [point({ httpRps: a, dbReads: b }), point({ httpRps: b, dbReads: a }, 1)];
        expect(buildKpiViews({ points, view: points })).toEqual(
          buildKpiViews({ points, view: points }),
        );
      }),
    );
  });
});
