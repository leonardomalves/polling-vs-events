/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        report.js
 * @description Round record (rates, validity, delivery), reduction between modes and the side-by-side text table; pure, no k6 imports.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export const NOTE = 'indicativo; a medição de referência é o make bench';
export const DELIVERY_NA = 'n/d no k6; use a tela /events ou make bench';

const MIN_CONNECTED_RATIO = 0.99;
const MIN_EMITTED_RATIO = 0.99;
const MAX_ERROR_RATIO = 0.005;

const pct = (r) => `${(r * 100).toFixed(1)}%`;

/**
 * Validity of one round (same thresholds as ADR 0005): clients connected >= 99% of the target, writes emitted >= 99%
 * of the planned ones, 5xx and failed requests <= 0.5%, and no API counter reset inside the window.
 */
export function evaluateValidity(i) {
  const reasons = [];
  const connectedRatio = i.clientsTarget > 0 ? i.clientsConnected / i.clientsTarget : 1;
  if (connectedRatio < MIN_CONNECTED_RATIO) {
    reasons.push(
      `clientes conectados abaixo de 99%: ${i.clientsConnected} de ${i.clientsTarget} (${pct(connectedRatio)})`,
    );
  }
  if (i.writesPlanned <= 0) {
    reasons.push('nenhuma escrita planejada');
  } else if (i.writesEmitted / i.writesPlanned < MIN_EMITTED_RATIO) {
    reasons.push(
      `escritas emitidas abaixo de 99% do planejado: ${i.writesEmitted} de ${i.writesPlanned} (${pct(i.writesEmitted / i.writesPlanned)})`,
    );
  }
  if (i.requestedPerSecond > 0 && i.effectivePerSecond < i.requestedPerSecond * MIN_EMITTED_RATIO) {
    reasons.push(
      `taxa de escrita efetiva abaixo de 99% da pedida: ${i.effectivePerSecond.toFixed(1)}/s de ${i.requestedPerSecond}/s (a API ou o k6 não acompanhou)`,
    );
  }
  const err5xx = i.httpTotal > 0 ? i.http5xx / i.httpTotal : 0;
  if (err5xx > MAX_ERROR_RATIO) {
    reasons.push(`respostas 5xx acima de 0,5%: ${i.http5xx} de ${i.httpTotal} (${pct(err5xx)})`);
  }
  if (i.failedRatio > MAX_ERROR_RATIO) {
    reasons.push(`requisições com falha no k6 acima de 0,5% (${pct(i.failedRatio)})`);
  }
  if (i.counterReset)
    reasons.push('contadores da API reiniciaram durante a janela (API reiniciada?)');
  if (!(i.seconds > 0)) reasons.push('janela de medição vazia (não houve leitura de /metrics)');
  return reasons;
}

/** Builds the JSON record of a round from the validated params, the window delta and the k6 values. */
export function buildRound(params, delta, k6, startedAt) {
  const s = delta.seconds > 0 ? delta.seconds : NaN;
  const rate = (n) => (Number.isFinite(s) ? n / s : 0);
  const mapRate = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, rate(v)]));
  const planned = k6.writesEmitted + k6.writesDropped;
  const polling = params.mode === 'polling';
  const effectivePerSecond = rate(delta.httpByKind.write || 0);
  const reasons = evaluateValidity({
    requestedPerSecond: params.writesPerSecond,
    effectivePerSecond,
    clientsTarget: params.clients,
    clientsConnected: polling ? k6.clientsStarted : k6.sseConnectedMin,
    writesPlanned: planned,
    writesEmitted: k6.writesEmitted,
    http5xx: delta.http5xx,
    httpTotal: delta.httpTotal,
    failedRatio: k6.failedRatio,
    counterReset: delta.counterReset,
    seconds: delta.seconds,
  });
  return {
    schemaVersion: 1,
    indicative: true,
    note: NOTE,
    mode: params.mode,
    startedAt,
    params: {
      clients: params.clients,
      writesPerSecond: params.writesPerSecond,
      durationSeconds: params.durationSeconds,
      pollIntervalMs: params.pollIntervalMs,
      rampSeconds: params.rampEffective,
      warmupSeconds: params.warmupEffective,
      seedTickets: params.seedTickets,
      writeMixCreatePct: params.createPct,
    },
    window: { seconds: delta.seconds },
    valid: reasons.length === 0,
    invalidReasons: reasons,
    db: {
      queriesPerSecond: rate(delta.dbTotal),
      readsPerSecond: rate(delta.dbReads),
      writesPerSecond: rate(delta.dbWrites),
      byKindPerSecond: mapRate(delta.dbByKind),
    },
    http: {
      requestsPerSecond: rate(delta.httpTotal),
      byKindPerSecond: mapRate(delta.httpByKind),
    },
    api: { cpuPercent: rate(delta.cpuSeconds) * 100 },
    sse: {
      connectedMin: k6.sseConnectedMin,
      connectedMax: k6.sseConnectedMax,
      lagP95Ms: delta.lagP95Ms,
      eventsPublishedPerSecond: rate(delta.published),
      eventsReceivedPerSecond: rate(delta.received),
    },
    writer: {
      writes_requested: params.writesPerSecond * params.totalSeconds,
      writes_emitted: k6.writesEmitted,
      writes_requested_per_s: params.writesPerSecond,
      writes_effective_per_s: effectivePerSecond,
      batch: params.writer.batch,
      vusPlanned: params.writer.preAllocatedVUs,
      vusMax: params.writer.maxVUs,
      vusPeakOfTest: k6.vusPeak,
      planned,
      emitted: k6.writesEmitted,
      dropped: k6.writesDropped,
      p95Ms: k6.writeP95Ms,
      errors: k6.writeErrors,
    },
    delivery: polling
      ? { measurable: true, ...k6.delivery }
      : { measurable: false, note: DELIVERY_NA },
    clients: {
      target: params.clients,
      connected: polling ? k6.clientsStarted : k6.sseConnectedMin,
    },
    thresholdsFailed: k6.thresholdsFailed,
  };
}

/** (1 - events / polling) * 100, or null when polling has no queries. */
export function reductionPercent(polling, events) {
  if (!Number.isFinite(polling) || !Number.isFinite(events) || polling <= 0) return null;
  return (1 - events / polling) * 100;
}

/** Share of the polling queries in total traffic: C/T / (C/T + W). Context only, never a substitute. */
export function expectedReductionPercent(clients, pollIntervalMs, writesPerSecond) {
  const rate = clients / (pollIntervalMs / 1000);
  return (rate / (rate + writesPerSecond)) * 100;
}

const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'n/d');
const f0 = (n) => (Number.isFinite(n) ? n.toFixed(0) : 'n/d');

function deliveryCell(r) {
  if (!r.delivery.measurable) return 'n/d';
  const d = r.delivery;
  return d.samples > 0
    ? `${f0(d.p50)} / ${f0(d.p95)} / ${f0(d.p99)} (${d.samples})`
    : 'sem amostras';
}

/** Side-by-side comparison; returns { reductionPercent, expectedReductionPercent, text }. */
export function compareRounds(polling, events) {
  const reduction = reductionPercent(polling.db.queriesPerSecond, events.db.queriesPerSecond);
  const p = polling.params;
  const expected = expectedReductionPercent(p.clients, p.pollIntervalMs, p.writesPerSecond);
  const rows = [['Métrica', 'polling', 'eventos']];
  const row = (label, a, b) => rows.push([label, String(a), String(b)]);
  row(
    'Queries/s no banco (total)',
    f1(polling.db.queriesPerSecond),
    f1(events.db.queriesPerSecond),
  );
  row('  leitura', f1(polling.db.readsPerSecond), f1(events.db.readsPerSecond));
  row('  escrita', f1(polling.db.writesPerSecond), f1(events.db.writesPerSecond));
  for (const kind of ['snapshot', 'poll', 'write', 'other']) {
    row(
      `  kind=${kind}`,
      f1(polling.db.byKindPerSecond[kind] || 0),
      f1(events.db.byKindPerSecond[kind] || 0),
    );
  }
  row(
    'Requisições HTTP/s (total)',
    f1(polling.http.requestsPerSecond),
    f1(events.http.requestsPerSecond),
  );
  for (const kind of ['snapshot', 'poll', 'write', 'other']) {
    row(
      `  kind=${kind}`,
      f1(polling.http.byKindPerSecond[kind] || 0),
      f1(events.http.byKindPerSecond[kind] || 0),
    );
  }
  row('CPU da API (% de 1 núcleo)', f1(polling.api.cpuPercent), f1(events.api.cpuPercent));
  row(
    'Conexões SSE (mín / pico)',
    `${f0(polling.sse.connectedMin)} / ${f0(polling.sse.connectedMax)}`,
    `${f0(events.sse.connectedMin)} / ${f0(events.sse.connectedMax)}`,
  );
  row(
    'Lag SSE no servidor p95 (ms)',
    polling.sse.lagP95Ms === null ? 'n/d' : f1(polling.sse.lagP95Ms),
    events.sse.lagP95Ms === null ? 'n/d' : f1(events.sse.lagP95Ms),
  );
  row('Entrega p50 / p95 / p99 (ms) (amostras)', deliveryCell(polling), 'n/d *');
  const wr = (r) => r.writer;
  row(
    'Escritas pedidas/s | efetivas/s (writes_effective_per_s)',
    `${wr(polling).writes_requested_per_s} | ${f1(wr(polling).writes_effective_per_s)}`,
    `${wr(events).writes_requested_per_s} | ${f1(wr(events).writes_effective_per_s)}`,
  );
  row(
    'Escritas pedidas x emitidas, total (writes_requested, writes_emitted)',
    `${wr(polling).writes_requested} x ${wr(polling).writes_emitted}`,
    `${wr(events).writes_requested} x ${wr(events).writes_emitted}`,
  );
  row(
    'Iterações descartadas pelo k6 (escritas não enviadas)',
    wr(polling).dropped,
    wr(events).dropped,
  );
  row('p95 de escrita (ms)', f1(polling.writer.p95Ms), f1(events.writer.p95Ms));
  row('Rodada válida', polling.valid ? 'sim' : 'NÃO', events.valid ? 'sim' : 'NÃO');

  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
  const fmt = (r) => `${r[0].padEnd(w[0])}  ${r[1].padStart(w[1])}  ${r[2].padStart(w[2])}`;
  const lines = [
    `Comparação polling x eventos (1 repetição; ${NOTE})`,
    `Parâmetros: ${p.clients} clientes, ${p.writesPerSecond} escritas/s, janela de ${p.durationSeconds}s, polling a cada ${p.pollIntervalMs} ms`,
    '',
    fmt(rows[0]),
    '-'.repeat(w[0] + w[1] + w[2] + 4),
    ...rows.slice(1).map(fmt),
    '',
    `* Entrega no modo eventos: ${DELIVERY_NA}.`,
    '',
    reduction === null
      ? 'Redução de queries/s no banco (eventos vs polling): n/d (polling sem queries)'
      : `Redução de queries/s no banco (eventos vs polling): ${reduction.toFixed(1)}%  (expectativa teórica C/T ÷ (C/T + W): ${expected.toFixed(1)}%)`,
  ];
  for (const r of [polling, events]) {
    if (!r.valid) lines.push(`Rodada ${r.mode} INVÁLIDA: ${r.invalidReasons.join('; ')}`);
    if (r.thresholdsFailed.length > 0) {
      lines.push(`Limiares do k6 violados (${r.mode}): ${r.thresholdsFailed.join(', ')}`);
    }
  }
  lines.push('Repetições alternadas e veredito oficial: make bench.');
  return {
    reductionPercent: reduction,
    expectedReductionPercent: expected,
    text: lines.join('\n') + '\n',
  };
}
