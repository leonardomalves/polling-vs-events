/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        compareView.test.ts
 * @description Benchmark reference card: formatting, and the guard that fails when the versioned JSON drifts from results/example-report.json.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildReference, median } from '../../../scripts/sync-benchmark-reference.mjs';
import reference from './benchmark-reference.json';
import { buildReferenceView, formatReportDate } from './compareView';

function readReport(): unknown {
  try {
    return JSON.parse(
      readFileSync(
        resolve(
          dirname(fileURLToPath(import.meta.url)),
          '../../../../../results/example-report.json',
        ),
        'utf8',
      ),
    );
  } catch {
    return null; // results/ is not part of the Docker build context (.dockerignore)
  }
}

const report = readReport();

describe('benchmark-reference.json', () => {
  // the guard only runs inside the repository, where results/example-report.json exists
  it.skipIf(report === null)(
    'matches results/example-report.json (run `node apps/web/scripts/sync-benchmark-reference.mjs`)',
    () => {
      expect(reference).toEqual(buildReference(report));
    },
  );

  it('has the numbers of both modes and a source path', () => {
    expect(reference.source).toBe('results/example-report.json');
    expect(reference.modes.polling.queriesPerSecond).toBeGreaterThan(
      reference.modes.events.queriesPerSecond,
    );
    expect(reference.modes.polling.validRuns).toBeGreaterThan(0);
  });
});

describe('median and buildReference', () => {
  it('takes the middle value, the mean of the middle pair, and ignores non-numbers', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(median([Number.NaN, 5])).toBe(5);
  });

  it('uses only the valid runs of each mode and tolerates a sparse report', () => {
    const ref = buildReference({
      runs: [
        { mode: 'polling', valid: true, db: { queriesPerSecond: 10 } },
        { mode: 'polling', valid: true, db: { queriesPerSecond: 30 } },
        { mode: 'polling', valid: false, db: { queriesPerSecond: 999 } },
      ],
    });
    expect(ref.modes.polling.queriesPerSecond).toBe(20);
    expect(ref.modes.polling.validRuns).toBe(2);
    expect(ref.modes.events.validRuns).toBe(0);
    expect(ref.modes.events.queriesPerSecond).toBeNull();
    expect(ref.gitSha).toBeNull();
  });
});

describe('buildReferenceView', () => {
  const view = buildReferenceView();

  it('formats the rows in pt-BR with units', () => {
    const byId = Object.fromEntries(view.rows.map((r) => [r.id, r]));
    expect(byId['queries']?.polling).toBe('520,6');
    expect(byId['queries']?.events).toBe('20,5');
    expect(byId['delivery']?.polling).toBe('1,9 s');
    expect(byId['delivery']?.events).toBe('45 ms');
    expect(byId['db-cpu']?.events).toMatch(/ %$/);
    expect(byId['writer']?.polling).toMatch(/ ms$/);
  });

  it('shows the reduction, the verdict, the commit, the parameters and the hardware', () => {
    expect(view.reduction).toBe('96,1 %');
    expect(view.verdict).toBe('RNF-001 a RNF-003: aprovados');
    expect(view.commit).toBe(reference.gitSha.slice(0, 7));
    expect(view.params).toContain('1.000 clientes');
    expect(view.params).toContain('20 escritas/s');
    expect(view.params).toContain('polling a cada 2 s');
    expect(view.params).toContain('60 s × 3 repetições');
    expect(view.hardware).toContain('i7-10700F');
    expect(view.hardware).toContain('16 núcleos lógicos');
    expect(view.hardware).toContain('Docker Desktop');
    expect(view.reportPath).toBe('results/example-report.md');
  });

  it('formats the report date in Brasília time and survives a bad date', () => {
    expect(formatReportDate('2026-11-30T13:55:34.003Z')).toBe('30/11/2026 10:55 (Brasília)');
    expect(formatReportDate(null)).toBe('data não informada');
    expect(formatReportDate('nope')).toBe('data não informada');
  });

  it('degrades on missing numbers instead of inventing them', () => {
    const empty = buildReferenceView({
      ...reference,
      gitSha: null as unknown as string,
      reductionPercent: null as unknown as number,
      verdicts: {} as unknown as typeof reference.verdicts,
      params: {
        ...reference.params,
        clients: null as unknown as number,
        writesPerSecond: null as unknown as number,
        pollIntervalMs: null as unknown as number,
        durationSeconds: null as unknown as number,
        repeats: null as unknown as number,
      },
      hardware: {
        ...reference.hardware,
        cpuModel: null as unknown as string,
        cpuCount: null as unknown as number,
        os: null as unknown as string,
      },
      modes: {
        polling: { ...reference.modes.polling, queriesPerSecond: null as unknown as number },
        events: reference.modes.events,
      },
    });
    expect(empty.reduction).toBe('—');
    expect(empty.verdict).toBe('sem veredito');
    expect(empty.commit).toBe('commit não informado');
    expect(empty.rows[0]?.polling).toBe('—');
    expect(empty.hardware).toBe('CPU não informada');
    expect(empty.params).toBe('');
  });

  it('flags a failing verdict', () => {
    const failing = buildReferenceView({
      ...reference,
      verdicts: { 'RNF-001': 'PASS', 'RNF-002': 'FAIL' } as unknown as typeof reference.verdicts,
    });
    expect(failing.verdict).toBe('RNF-001 a RNF-002: ver o relatório');
  });
});
