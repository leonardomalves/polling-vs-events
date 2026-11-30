/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        report.test.ts
 * @description UT-062: report summary, schema validation and report.md rendering (invalid runs, verdicts, hardware notice).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HARDWARE_NOTICE, renderReport } from '../../src/report/render.js';
import { assertReport, validateReport } from '../../src/report/schema.js';
import { buildSummary, pairedRates } from '../../src/report/summary.js';
import { makeReport, makeRun } from '../fixtures/factories.js';

const ctx = {
  modes: ['polling', 'events'] as const,
  clients: 1000,
  pollIntervalMs: 2000,
  writesPerSecond: 20,
  minReductionPercent: 90,
  maxP95Ms: 200,
};

describe('UT-061 summary and verdicts from runs', () => {
  it('computes reduction, expectation and PASS verdicts', () => {
    const runs = [makeRun('polling', 1), makeRun('events', 1)];
    const s = buildSummary(runs, ctx);
    expect(s.reductionPercent?.median).toBeCloseTo(90, 10);
    expect(s.expectedReductionPercent).toBeCloseTo(96.1538, 3);
    expect(s.verdicts).toEqual({ 'RNF-001': 'PASS', 'RNF-002': 'PASS', 'RNF-003': 'PASS' });
  });

  it('FAIL when the reduction is below the threshold or P95 is above', () => {
    const runs = [
      makeRun('polling', 1),
      makeRun('events', 1, {
        db: { ...makeRun('events', 1).db, queriesPerSecond: 50 },
        latencyMs: { p50: 100, p95: 250, p99: 300, samples: 10 },
      }),
    ];
    const s = buildSummary(runs, ctx);
    expect(s.verdicts['RNF-001']).toBe('FAIL');
    expect(s.verdicts['RNF-002']).toBe('FAIL');
  });

  it('invalid runs are excluded; a mode without valid runs is INCONCLUSIVE (US-001-CA-04)', () => {
    const runs = [
      makeRun('polling', 1),
      makeRun('events', 1, { valid: false, invalidReasons: ['clientes conectados abaixo de 99%'] }),
    ];
    const s = buildSummary(runs, ctx);
    expect(s.reductionPercent).toBeNull();
    expect(s.verdicts['RNF-001']).toBe('INCONCLUSIVE');
    expect(s.verdicts['RNF-002']).toBe('INCONCLUSIVE');
    expect(s.verdicts['RNF-003']).toBe('PASS');
  });

  it('RNF-003 fails when a requested mode was never executed', () => {
    const s = buildSummary([makeRun('polling', 1)], ctx);
    expect(s.verdicts['RNF-003']).toBe('FAIL');
  });

  it('pairs only repeats where both modes are valid, sorted', () => {
    const runs = [
      makeRun('polling', 2),
      makeRun('events', 2),
      makeRun('polling', 1),
      makeRun('events', 1, { valid: false, invalidReasons: ['x'] }),
      makeRun('polling', 3),
    ];
    expect(pairedRates(runs).map((p) => p.repeat)).toEqual([2]);
  });

  it('PT: with valid runs only, the median reduction lies within [min, max]', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            p: fc.double({ min: 10, max: 1000, noNaN: true }),
            e: fc.double({ min: 0, max: 1000, noNaN: true }),
          }),
          { minLength: 1, maxLength: 7 },
        ),
        (pairs) => {
          const runs = pairs.flatMap(({ p, e }, i) => [
            makeRun('polling', i + 1, { db: { ...makeRun('polling', 1).db, queriesPerSecond: p } }),
            makeRun('events', i + 1, { db: { ...makeRun('events', 1).db, queriesPerSecond: e } }),
          ]);
          const red = buildSummary(runs, ctx).reductionPercent;
          return red !== null && red.min <= red.median + 1e-9 && red.median <= red.max + 1e-9;
        },
      ),
    );
  });
});

describe('UT-062 schema validation', () => {
  const valid = makeReport([makeRun('polling', 1), makeRun('events', 1)]);

  it('accepts a well formed report', () => {
    expect(validateReport(valid)).toEqual([]);
    expect(() => assertReport(valid)).not.toThrow();
  });

  it('rejects non-objects and wrong versions', () => {
    expect(validateReport(null)).toEqual(['relatório: objeto esperado']);
    expect(validateReport({ ...valid, schemaVersion: 2 })).toContain('schemaVersion: 1 esperado');
  });

  it('flags every kind of structural problem', () => {
    const broken = {
      schemaVersion: 1,
      generatedAt: 'not a date',
      gitSha: 3,
      params: { a: { nested: true } },
      hardware: {
        cpuModel: 1,
        os: 2,
        dockerVersion: 3,
        cpuCount: 'x',
        memGiB: 'y',
        dockerCpus: 'z',
      },
      runs: [
        null,
        { mode: 'other', repeat: 'a', valid: 'yes', invalidReasons: 'no', window: 1 },
        { ...makeRun('polling', 1), valid: false, invalidReasons: [] },
        { ...makeRun('polling', 1), valid: true, invalidReasons: ['x'] },
        { ...makeRun('polling', 1), db: 5, api: { cpuPercentMean: 'a' } },
      ],
      summary: {
        reductionPercent: { median: 'x' },
        verdicts: { 'RNF-001': 'MAYBE', 'RNF-003': 'INCONCLUSIVE' },
      },
    };
    const errors = validateReport(broken);
    expect(errors.some((e) => e.startsWith('generatedAt'))).toBe(true);
    expect(errors.some((e) => e.startsWith('gitSha'))).toBe(true);
    expect(errors.some((e) => e.startsWith('params.a'))).toBe(true);
    expect(errors.some((e) => e.startsWith('hardware.cpuModel'))).toBe(true);
    expect(errors.some((e) => e.startsWith('hardware.dockerCpus'))).toBe(true);
    expect(errors).toContain('runs[0]: objeto esperado');
    expect(errors.some((e) => e.startsWith('runs[1].mode'))).toBe(true);
    expect(errors).toContain('runs[2]: execução inválida exige ao menos um motivo');
    expect(errors).toContain('runs[3]: execução válida não pode ter motivos de invalidez');
    expect(errors).toContain('runs[4].db: objeto esperado');
    expect(errors.some((e) => e.startsWith('summary.reductionPercent.median'))).toBe(true);
    expect(errors).toContain('summary.verdicts.RNF-001: PASS, FAIL ou INCONCLUSIVE');
    expect(errors).toContain('summary.verdicts.RNF-003: PASS ou FAIL');
    expect(errors).toContain('summary.expectedReductionPercent: número esperado');
    expect(() => assertReport(broken)).toThrow(/report.json inválido/);
  });

  it('flags missing top-level blocks', () => {
    const errors = validateReport({
      schemaVersion: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      gitSha: 'a',
    });
    expect(errors).toContain('params: objeto esperado');
    expect(errors).toContain('hardware: objeto esperado');
    expect(errors).toContain('runs: lista esperada');
    expect(errors).toContain('summary: objeto esperado');
    const e2 = validateReport({
      ...valid,
      summary: { reductionPercent: null, expectedReductionPercent: 1, verdicts: 5 },
    });
    expect(e2).toContain('summary.verdicts: objeto esperado');
  });
});

describe('UT-062 report.md rendering', () => {
  const runs = [
    makeRun('polling', 1),
    makeRun('events', 1),
    makeRun('polling', 2, {
      valid: false,
      invalidReasons: ['CPU alta | motivo com pipe', 'segundo motivo'],
    }),
    makeRun('events', 2),
  ];
  const md = renderReport(makeReport(runs));

  it('has the nine parts of docs/03 9.5 and the hardware notice', () => {
    expect(md).toContain('# Relatório do benchmark');
    expect(md).toContain(HARDWARE_NOTICE);
    for (const heading of [
      '## 1. Parâmetros efetivos',
      '## 2. Hardware e ambiente',
      '## 3. Comparação entre os modos',
      '## 4. Veredito dos requisitos',
      '## 5. Execuções inválidas',
      '## 6. Custo do carregamento inicial',
      '## 7. Custo deslocado para a API',
      '## 8. Como reproduzir',
    ]) {
      expect(md).toContain(heading);
    }
  });

  it('lists parameters and hardware', () => {
    expect(md).toContain('| `CLIENTS` | 100 |');
    expect(md).toContain('Test CPU');
    expect(md).toContain('99.0.0');
  });

  it('shows the invalid run with its reasons and escapes pipes', () => {
    expect(md).toContain('Polling | 2 | CPU alta \\| motivo com pipe; segundo motivo');
    expect(md).toContain('Repetições válidas / executadas | 1 / 2 | 2 / 2');
  });

  it('prints verdicts, measured reduction and theoretical context apart', () => {
    expect(md).toContain('**PASS**');
    expect(md).toContain('Redução medida (mediana): **90.0%**');
    expect(md).toContain('Expectativa teórica');
    expect(md).toContain('apenas como contexto');
  });

  it('reproduction section uses the profile and the effective parameters', () => {
    expect(md).toContain('make bench-ci');
    expect(md).toContain('CLIENTS=100 WRITES_PER_SECOND=5');
  });

  it('is deterministic', () => {
    expect(renderReport(makeReport(runs))).toBe(md);
  });

  it('without valid runs says the reduction is undetermined and INCONCLUSIVE', () => {
    const none = renderReport(
      makeReport([
        makeRun('polling', 1, { valid: false, invalidReasons: ['a'] }),
        makeRun('events', 1, { valid: false, invalidReasons: ['b'] }),
      ]),
    );
    expect(none).toContain('Redução **indeterminada**');
    expect(none).toContain('**INCONCLUSIVE**');
    expect(none).toContain('n/d');
    expect(none).toContain('sem execução válida do modo eventos');
  });

  it('with no invalid runs says so; undefined pair ratio and missing docker CPUs are rendered', () => {
    const clean = renderReport(
      makeReport(
        [
          makeRun('polling', 1, { db: { ...makeRun('polling', 1).db, queriesPerSecond: 0 } }),
          makeRun('events', 1),
        ],
        {
          hardware: {
            cpuModel: 'x',
            cpuCount: 1,
            memGiB: 1,
            os: 'o',
            dockerVersion: 'd',
            dockerCpus: null,
          },
          params: { BENCH_PROFILE: 'full', CLIENTS: 5 },
        },
      ),
    );
    expect(clean).toContain('Nenhuma execução foi marcada como inválida.');
    expect(clean).toContain('indefinida');
    expect(clean).toContain('não informado');
    expect(clean).toContain('make bench');
    expect(clean).toContain('limiar');
  });
});
