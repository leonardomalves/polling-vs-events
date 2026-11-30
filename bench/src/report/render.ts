/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        render.ts
 * @description Renders results/report.md from a BenchReport with the nine sections of docs/03 section 9.5; pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { reductionPercent, spread } from '../stats/reduction.js';
import type { Spread } from '../stats/reduction.js';
import { pairedRates, validRuns } from './summary.js';
import type { BenchReport, Mode, RunReport } from './schema.js';

const MODES: readonly Mode[] = ['polling', 'events'];

const MODE_LABEL: Record<Mode, string> = {
  polling: 'Polling',
  events: 'Eventos (Redis Pub/Sub + SSE)',
};

export const HARDWARE_NOTICE =
  'Os valores deste relatório só valem para o hardware e os parâmetros declarados abaixo. Compare as razões entre os modos, não os valores absolutos entre máquinas diferentes.';

const fmt = (n: number, digits = 1): string => n.toFixed(digits);

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [
    `| ${header.map(cell).join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ];
  return lines.join('\n');
}

function fmtSpread(s: Spread, digits = 1): string {
  return `${fmt(s.median, digits)} (${fmt(s.min, digits)} a ${fmt(s.max, digits)})`;
}

type Pick = (r: RunReport) => number;

/** Median and min-max of one metric over the valid runs of a mode; "n/d" when there is none. */
function metricCell(runs: readonly RunReport[], mode: Mode, pick: Pick, digits = 1): string {
  const values = validRuns(runs, mode).map(pick);
  return values.length === 0 ? 'n/d' : fmtSpread(spread(values), digits);
}

function paramNumber(report: BenchReport, key: string): number | null {
  const v = report.params[key];
  return typeof v === 'number' ? v : null;
}

/** Renders the Markdown report. Same input always yields the same output. */
export function renderReport(report: BenchReport): string {
  const out: string[] = [];
  const runs = report.runs;
  const { summary } = report;

  // 1. title and notice
  out.push('# Relatório do benchmark: polling vs eventos');
  out.push('');
  out.push(`Gerado em ${report.generatedAt} · commit \`${report.gitSha}\``);
  out.push('');
  out.push(`> **Aviso:** ${HARDWARE_NOTICE}`);
  out.push('');

  // 2. parameters
  out.push('## 1. Parâmetros efetivos');
  out.push('');
  const paramRows = Object.entries(report.params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => [`\`${k}\``, String(v)]);
  out.push(table(['Parâmetro', 'Valor'], paramRows));
  out.push('');

  // 3. hardware
  out.push('## 2. Hardware e ambiente');
  out.push('');
  const hw = report.hardware;
  out.push(
    table(
      ['Item', 'Valor'],
      [
        ['CPU', hw.cpuModel],
        ['Núcleos lógicos', String(hw.cpuCount)],
        ['Memória (GiB)', fmt(hw.memGiB, 1)],
        ['Sistema operacional', hw.os],
        ['Docker', hw.dockerVersion],
        ['CPUs do Docker', hw.dockerCpus === null ? 'não informado' : String(hw.dockerCpus)],
      ],
    ),
  );
  out.push('');

  // 4. comparison table
  out.push('## 3. Comparação entre os modos');
  out.push('');
  out.push(
    'Mediana e intervalo (mínimo a máximo) das repetições **válidas** de cada modo. CPU em percentual de um núcleo (100% = um núcleo).',
  );
  out.push('');
  const metrics: Array<[string, Pick, number]> = [
    ['Queries/s no banco (total)', (r) => r.db.queriesPerSecond, 1],
    ['Queries/s no banco (leitura)', (r) => r.db.readsPerSecond, 1],
    ['Queries/s no banco (escrita)', (r) => r.db.writesPerSecond, 1],
    ['CPU do banco, média (%)', (r) => r.db.cpuPercentMean, 1],
    ['CPU do banco, P95 (%)', (r) => r.db.cpuPercentP95, 1],
    ['Conexões no banco, média', (r) => r.db.connectionsMean, 1],
    ['Conexões no banco, máximo', (r) => r.db.connectionsMax, 0],
    ['CPU da API, média (%)', (r) => r.api.cpuPercentMean, 1],
    ['Memória da API, máximo (MiB)', (r) => r.api.memMiBMax, 0],
    ['CPU do Redis, média (%)', (r) => r.redis.cpuPercentMean, 1],
    ['Latência de entrega P50 (ms)', (r) => r.latencyMs.p50, 1],
    ['Latência de entrega P95 (ms)', (r) => r.latencyMs.p95, 1],
    ['Latência de entrega P99 (ms)', (r) => r.latencyMs.p99, 1],
    ['Amostras de latência', (r) => r.latencyMs.samples, 0],
    ['Latência de escrita P95 no k6 (ms)', (r) => r.writer.p95Ms, 1],
  ];
  out.push(
    table(
      ['Métrica', ...MODES.map((m) => MODE_LABEL[m])],
      [
        [
          'Repetições válidas / executadas',
          ...MODES.map(
            (m) => `${validRuns(runs, m).length} / ${runs.filter((r) => r.mode === m).length}`,
          ),
        ],
        ...metrics.map(([label, pick, digits]) => [
          label,
          ...MODES.map((m) => metricCell(runs, m, pick, digits)),
        ]),
      ],
    ),
  );
  out.push('');
  out.push('### Redução de queries/s no banco');
  out.push('');
  if (summary.reductionPercent === null) {
    out.push(
      'Redução **indeterminada**: pelo menos um dos modos não tem repetição válida (ver a seção de execuções inválidas).',
    );
  } else {
    out.push(
      `Redução medida (mediana): **${fmt(summary.reductionPercent.median)}%** (mínimo ${fmt(summary.reductionPercent.min)}%, máximo ${fmt(summary.reductionPercent.max)}%).`,
    );
  }
  out.push('');
  out.push(
    `Expectativa teórica C/T ÷ (C/T + W) = ${fmt(summary.expectedReductionPercent)}%. Impressa apenas como contexto; o veredito usa somente o valor medido.`,
  );
  out.push('');
  const pairs = pairedRates(runs);
  if (pairs.length > 0) {
    out.push('Razão por repetição (repetições em que os dois modos são válidos):');
    out.push('');
    out.push(
      table(
        ['Repetição', 'Queries/s polling', 'Queries/s eventos', 'Redução (%)'],
        pairs.map((p) => {
          const r = reductionPercent(p.polling, p.events);
          return [
            String(p.repeat),
            fmt(p.polling),
            fmt(p.events),
            r === null ? 'indefinida' : fmt(r),
          ];
        }),
      ),
    );
    out.push('');
  }

  // 5. verdicts
  out.push('## 4. Veredito dos requisitos');
  out.push('');
  const minRed = paramNumber(report, 'BENCH_MIN_REDUCTION_PCT');
  const maxP95 = paramNumber(report, 'BENCH_MAX_P95_MS');
  const v = summary.verdicts;
  const eventsP95 = validRuns(runs, 'events').map((r) => r.latencyMs.p95);
  const eventsP95Text =
    eventsP95.length > 0
      ? `P95 de entrega no modo eventos (mediana): ${fmt(spread(eventsP95).median)} ms`
      : 'sem execução válida do modo eventos';
  out.push(
    table(
      ['Requisito', 'Critério', 'Veredito', 'Evidência'],
      [
        [
          'RNF-001',
          `Redução de queries/s no banco ≥ ${minRed ?? 'limiar'}%`,
          `**${v['RNF-001']}**`,
          summary.reductionPercent
            ? `redução medida ${fmt(summary.reductionPercent.median)}%`
            : 'sem repetição válida em algum dos modos',
        ],
        [
          'RNF-002',
          `P95 de entrega < ${maxP95 ?? 'limiar'} ms no modo eventos`,
          `**${v['RNF-002']}**`,
          eventsP95Text,
        ],
        [
          'RNF-003',
          'Relatório gerado com todos os modos executados',
          `**${v['RNF-003']}**`,
          `${runs.length} execuções registradas`,
        ],
      ],
    ),
  );
  out.push('');
  out.push(
    'INCONCLUSIVE significa que não há execução válida suficiente para decidir; nunca é tratado como PASS.',
  );
  out.push('');

  // 6. invalid runs
  out.push('## 5. Execuções inválidas');
  out.push('');
  const invalid = runs.filter((r) => !r.valid);
  if (invalid.length === 0) {
    out.push('Nenhuma execução foi marcada como inválida.');
  } else {
    out.push(
      'Execuções inválidas (RN-008) não entram nas medianas. Se nenhuma repetição de um modo for válida, o veredito é INCONCLUSIVE.',
    );
    out.push('');
    out.push(
      table(
        ['Modo', 'Repetição', 'Motivos'],
        invalid.map((r) => [MODE_LABEL[r.mode], String(r.repeat), r.invalidReasons.join('; ')]),
      ),
    );
  }
  out.push('');

  // 7. initial load
  out.push('## 6. Custo do carregamento inicial');
  out.push('');
  out.push(
    'Queries de leitura do papel `pve_app` entre o início da rampa e o fim da rampa de conexão. Reportado à parte: não entra nas queries/s da janela de medição.',
  );
  out.push('');
  out.push(
    table(
      ['Modo', 'Repetição', 'Queries na rampa'],
      [...runs]
        .sort((a, b) => a.repeat - b.repeat || a.mode.localeCompare(b.mode))
        .map((r) => [MODE_LABEL[r.mode], String(r.repeat), String(r.initialLoad.queries)]),
    ),
  );
  out.push('');

  // 8. shifted cost
  out.push('## 7. Custo deslocado para a API');
  out.push('');
  out.push(
    'Menos queries no banco não significa menos trabalho no sistema: o modo eventos mantém conexões abertas na API. A CPU e a memória da API ficam ao lado da CPU do banco para mostrar para onde o custo vai.',
  );
  out.push('');
  out.push(
    table(
      [
        'Modo',
        'CPU do banco (%)',
        'CPU da API (%)',
        'CPU do Redis (%)',
        'Memória da API máx. (MiB)',
        'Queries/s vistas pela API',
      ],
      MODES.map((m) => [
        MODE_LABEL[m],
        metricCell(runs, m, (r) => r.db.cpuPercentMean),
        metricCell(runs, m, (r) => r.api.cpuPercentMean),
        metricCell(runs, m, (r) => r.redis.cpuPercentMean),
        metricCell(runs, m, (r) => r.api.memMiBMax, 0),
        metricCell(runs, m, (r) => r.api.queriesPerSecondFromMetrics),
      ]),
    ),
  );
  out.push('');

  // 9. reproduce
  out.push('## 8. Como reproduzir');
  out.push('');
  const profile = String(report.params['BENCH_PROFILE'] ?? 'full');
  const target = profile === 'ci' ? 'make bench-ci' : 'make bench';
  const envKeys = [
    'CLIENTS',
    'WRITES_PER_SECOND',
    'POLL_INTERVAL_MS',
    'DURATION_SECONDS',
    'WARMUP_SECONDS',
    'BENCH_REPEATS',
  ];
  const envPart = envKeys
    .filter((k) => report.params[k] !== undefined)
    .map((k) => `${k}=${String(report.params[k])}`)
    .join(' ');
  out.push('Só Docker e `make` são necessários (RNF-003). Na raiz do repositório:');
  out.push('');
  out.push('```bash');
  out.push(target);
  out.push('# com os mesmos parâmetros deste relatório:');
  out.push(`${envPart} ${target}`.trim());
  out.push('```');
  out.push('');
  out.push(
    'O relatório é gerado a partir de `results/report.json`; nenhum número é editado à mão (ADR 0005).',
  );
  out.push('');
  return out.join('\n');
}
