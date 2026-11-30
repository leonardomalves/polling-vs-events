/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        schema.ts
 * @description BenchReport types (docs/03 section 9.5) and a dependency-free structural validator; pure.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export type Mode = 'polling' | 'events';
export type VerdictValue = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface RunReport {
  mode: Mode;
  repeat: number;
  valid: boolean;
  invalidReasons: string[];
  window: { startedAt: string; seconds: number };
  db: {
    queriesPerSecond: number;
    readsPerSecond: number;
    writesPerSecond: number;
    cpuPercentMean: number;
    cpuPercentP95: number;
    connectionsMean: number;
    connectionsMax: number;
  };
  api: { cpuPercentMean: number; memMiBMax: number; queriesPerSecondFromMetrics: number };
  redis: { cpuPercentMean: number };
  latencyMs: { p50: number; p95: number; p99: number; samples: number };
  writer: { planned: number; emitted: number; p95Ms: number };
  clients: { target: number; connectedMin: number };
  /** Cost of the initial load (ramp), reported apart from the steady-state window. */
  initialLoad: { queries: number };
}

export interface BenchReport {
  schemaVersion: 1;
  generatedAt: string;
  gitSha: string;
  params: Record<string, string | number | boolean>;
  hardware: {
    cpuModel: string;
    cpuCount: number;
    memGiB: number;
    os: string;
    dockerVersion: string;
    dockerCpus: number | null;
  };
  runs: RunReport[];
  summary: {
    reductionPercent: { median: number; min: number; max: number } | null;
    expectedReductionPercent: number;
    verdicts: {
      'RNF-001': VerdictValue;
      'RNF-002': VerdictValue;
      'RNF-003': 'PASS' | 'FAIL';
    };
  };
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function checkNumbers(errors: string[], path: string, v: unknown, keys: readonly string[]): void {
  if (!isObj(v)) {
    errors.push(`${path}: objeto esperado`);
    return;
  }
  for (const k of keys) {
    if (!isNum(v[k])) errors.push(`${path}.${k}: número finito esperado`);
  }
}

/** Returns the list of structural problems of `value` against the BenchReport schema (empty = valid). */
export function validateReport(value: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(value)) return ['relatório: objeto esperado'];
  if (value['schemaVersion'] !== 1) errors.push('schemaVersion: 1 esperado');
  if (!isStr(value['generatedAt']) || Number.isNaN(Date.parse(value['generatedAt']))) {
    errors.push('generatedAt: data ISO 8601 esperada');
  }
  if (!isStr(value['gitSha'])) errors.push('gitSha: texto esperado');

  const params = value['params'];
  if (!isObj(params)) {
    errors.push('params: objeto esperado');
  } else {
    for (const [k, v] of Object.entries(params)) {
      if (!isStr(v) && !isNum(v) && typeof v !== 'boolean') {
        errors.push(`params.${k}: texto, número ou booleano esperado`);
      }
    }
  }

  const hw = value['hardware'];
  if (!isObj(hw)) {
    errors.push('hardware: objeto esperado');
  } else {
    for (const k of ['cpuModel', 'os', 'dockerVersion']) {
      if (!isStr(hw[k])) errors.push(`hardware.${k}: texto esperado`);
    }
    for (const k of ['cpuCount', 'memGiB']) {
      if (!isNum(hw[k])) errors.push(`hardware.${k}: número esperado`);
    }
    if (hw['dockerCpus'] !== null && !isNum(hw['dockerCpus'])) {
      errors.push('hardware.dockerCpus: número ou null esperado');
    }
  }

  const runs = value['runs'];
  if (!Array.isArray(runs)) {
    errors.push('runs: lista esperada');
  } else {
    runs.forEach((r: unknown, i: number) => {
      const p = `runs[${i}]`;
      if (!isObj(r)) {
        errors.push(`${p}: objeto esperado`);
        return;
      }
      if (r['mode'] !== 'polling' && r['mode'] !== 'events')
        errors.push(`${p}.mode: polling ou events`);
      if (!isNum(r['repeat'])) errors.push(`${p}.repeat: número esperado`);
      if (typeof r['valid'] !== 'boolean') errors.push(`${p}.valid: booleano esperado`);
      const reasons = r['invalidReasons'];
      if (!Array.isArray(reasons) || !reasons.every(isStr)) {
        errors.push(`${p}.invalidReasons: lista de textos esperada`);
      } else if (r['valid'] === false && reasons.length === 0) {
        errors.push(`${p}: execução inválida exige ao menos um motivo`);
      } else if (r['valid'] === true && reasons.length > 0) {
        errors.push(`${p}: execução válida não pode ter motivos de invalidez`);
      }
      const w = r['window'];
      if (!isObj(w) || !isStr(w['startedAt']) || !isNum(w['seconds'])) {
        errors.push(`${p}.window: { startedAt, seconds } esperado`);
      }
      checkNumbers(errors, `${p}.db`, r['db'], [
        'queriesPerSecond',
        'readsPerSecond',
        'writesPerSecond',
        'cpuPercentMean',
        'cpuPercentP95',
        'connectionsMean',
        'connectionsMax',
      ]);
      checkNumbers(errors, `${p}.api`, r['api'], [
        'cpuPercentMean',
        'memMiBMax',
        'queriesPerSecondFromMetrics',
      ]);
      checkNumbers(errors, `${p}.redis`, r['redis'], ['cpuPercentMean']);
      checkNumbers(errors, `${p}.latencyMs`, r['latencyMs'], ['p50', 'p95', 'p99', 'samples']);
      checkNumbers(errors, `${p}.writer`, r['writer'], ['planned', 'emitted', 'p95Ms']);
      checkNumbers(errors, `${p}.clients`, r['clients'], ['target', 'connectedMin']);
      checkNumbers(errors, `${p}.initialLoad`, r['initialLoad'], ['queries']);
    });
  }

  const summary = value['summary'];
  if (!isObj(summary)) {
    errors.push('summary: objeto esperado');
  } else {
    const red = summary['reductionPercent'];
    if (red !== null)
      checkNumbers(errors, 'summary.reductionPercent', red, ['median', 'min', 'max']);
    if (!isNum(summary['expectedReductionPercent'])) {
      errors.push('summary.expectedReductionPercent: número esperado');
    }
    const v = summary['verdicts'];
    if (!isObj(v)) {
      errors.push('summary.verdicts: objeto esperado');
    } else {
      for (const k of ['RNF-001', 'RNF-002']) {
        if (v[k] !== 'PASS' && v[k] !== 'FAIL' && v[k] !== 'INCONCLUSIVE') {
          errors.push(`summary.verdicts.${k}: PASS, FAIL ou INCONCLUSIVE`);
        }
      }
      if (v['RNF-003'] !== 'PASS' && v['RNF-003'] !== 'FAIL') {
        errors.push('summary.verdicts.RNF-003: PASS ou FAIL');
      }
    }
  }
  return errors;
}

/** Type guard that throws with every structural problem listed. */
export function assertReport(value: unknown): asserts value is BenchReport {
  const errors = validateReport(value);
  if (errors.length > 0) throw new Error(`report.json inválido:\n- ${errors.join('\n- ')}`);
}
