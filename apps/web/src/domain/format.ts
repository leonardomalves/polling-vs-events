/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        format.ts
 * @description pt-BR number, unit and time formatting for the telemetry dashboard ("sem dados" for missing values).
 *
 * Copyright (c) 2026 Leonardo Lima
 */

import { niceScale, type NiceScale } from './chartMath';

export type UnitKind =
  'reqps' | 'qps' | 'evps' | 'seconds' | 'percent' | 'bytes' | 'count' | 'cores';

export interface Formatted {
  /** The number (or "sem dados"). */
  value: string;
  unit: string;
  /** Value and unit as one string. */
  text: string;
}

export const NO_DATA = 'sem dados';

const LOCALE = 'pt-BR';
const MIB = 1024 * 1024;

function nf(value: number, maxFraction: number, minFraction = 0): string {
  return new Intl.NumberFormat(LOCALE, {
    maximumFractionDigits: maxFraction,
    minimumFractionDigits: minFraction,
  }).format(value);
}

/** Rates always carry one decimal (a stable width, so the cards do not jitter). */
function rate(value: number): string {
  return nf(value, 1, 1);
}

function make(value: string, unit: string): Formatted {
  return { value, unit, text: unit === '' ? value : `${value} ${unit}` };
}

export function noData(): Formatted {
  return { value: NO_DATA, unit: '', text: NO_DATA };
}

/** Replaces the unit of a formatted value, keeping "sem dados" untouched. */
export function withUnit(f: Formatted, unit: string): Formatted {
  return f.value === NO_DATA ? f : { value: f.value, unit, text: `${f.value} ${unit}` };
}

export function formatSeconds(seconds: number): Formatted {
  if (seconds < 0.000_001) return make(nf(0, 0), 'ms');
  if (seconds < 1) {
    // milliseconds: one decimal below 10 ms, none from 10 ms on; seconds always carry one decimal
    const ms = seconds * 1000;
    return make(ms < 10 ? nf(ms, 1, 1) : nf(ms, 0), 'ms');
  }
  return make(nf(seconds, 1, 1), 's');
}

export function formatBytes(bytes: number): Formatted {
  const mib = bytes / MIB;
  if (mib >= 1024) return make(nf(mib / 1024, 2), 'GiB');
  return make(nf(mib, mib < 100 ? 1 : 0), 'MiB');
}

export function formatValue(kind: UnitKind, value: number | null | undefined): Formatted {
  if (value === null || value === undefined || !Number.isFinite(value)) return noData();
  switch (kind) {
    case 'reqps':
      return make(rate(value), 'req/s');
    case 'qps':
      return make(rate(value), 'consultas/s');
    case 'evps':
      return make(rate(value), 'eventos/s');
    case 'seconds':
      return formatSeconds(value);
    case 'percent':
      // one decimal, two below 1 %
      return make(Math.abs(value) < 1 ? nf(value, 2, 2) : nf(value, 1, 1), '%');
    case 'bytes':
      return formatBytes(value);
    case 'cores':
      return make(nf(value, 2), 'núcleos');
    case 'count':
      return make(nf(value, 0), '');
  }
}

/** Multiplier from the metric's base unit to the unit shown on the axis (bytes to MiB, s to ms). */
export function axisFactor(kind: UnitKind, max: number): number {
  if (kind === 'bytes') return 1 / MIB;
  if (kind === 'seconds') return Math.abs(max) < 1 ? 1000 : 1;
  return 1;
}

/**
 * "Nice" axis computed in the display unit (0, 20, 40, 60 MiB, not 19,07 MiB) and returned in the
 * base unit, so the chart maps values as usual.
 */
export function niceAxis(kind: UnitKind, min: number, max: number, targetTicks = 5): NiceScale {
  const factor = axisFactor(kind, max);
  const scale = niceScale(min * factor, max * factor, targetTicks, kind === 'count');
  const back = (v: number): number => Number((v / factor).toPrecision(12));
  return { min: back(scale.min), max: back(scale.max), ticks: scale.ticks.map(back) };
}

/** Axis labels never carry more decimals than this. */
const MAX_TICK_DECIMALS = 2;

function fixedNf(value: number, decimals: number): string {
  return nf(value, decimals, decimals);
}

/** Decimal places needed to tell apart ticks `step` apart (0.5 -> 1, 0.25 -> 2, whole steps -> 0). */
export function decimalsForStep(step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return 0;
  for (let d = 0; d < 6; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9) return d;
  }
  return 6;
}

/**
 * Axis labels for ascending, evenly spaced ticks. The decimals follow the tick step, so two ticks
 * never print the same label (percent, ms, s, MiB and plain numbers alike).
 */
export function formatAxisTicks(kind: UnitKind, ticks: readonly number[]): string[] {
  if (ticks.length === 0) return [];
  const step = ticks.length > 1 ? Math.abs((ticks[1] as number) - (ticks[0] as number)) : 0;
  const top = Math.max(...ticks.map(Math.abs));
  let factor = 1;
  let unit = '';
  switch (kind) {
    case 'percent':
      unit = ' %';
      break;
    case 'seconds':
      if (top < 1) {
        factor = 1000;
        unit = ' ms';
      } else unit = ' s';
      break;
    case 'bytes':
      factor = 1 / MIB;
      unit = ' MiB';
      break;
    default:
      break;
  }
  const scaledStep = step * factor;
  let decimals = decimalsForStep(Number(scaledStep.toPrecision(10)));
  const render = (d: number): string[] => ticks.map((t) => `${fixedNf(t * factor, d)}${unit}`);
  decimals = Math.min(decimals, MAX_TICK_DECIMALS);
  let labels = render(decimals);
  while (new Set(labels).size < labels.length && decimals < MAX_TICK_DECIMALS) {
    labels = render(++decimals);
  }
  // still repeated (a near-zero span): thin the labels instead of printing more digits
  const seen = new Set<string>();
  return labels.map((label) => {
    if (seen.has(label)) return '';
    seen.add(label);
    return label;
  });
}

/** Age of the last scrape, e.g. "1,2 s" or "2 min 5 s". */
export function formatAge(ms: number): string {
  if (ms < 0) return `${nf(0, 1, 1)} s`;
  if (ms < 60_000) return `${nf(ms / 1000, 1, 1)} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes} min ${seconds} s`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** HH:mm:ss in the viewer's local time zone. */
export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Relative axis label: "agora", "-30 s", "-4 min", "-1 min 30 s". */
export function formatRelative(msBefore: number): string {
  const s = Math.max(0, Math.round(msBefore / 1000));
  if (s === 0) return 'agora';
  if (s < 60) return `-${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `-${m} min` : `-${m} min ${rest} s`;
}

export function formatTrend(direction: 'up' | 'down' | 'flat', changePct: number | null): string {
  if (direction === 'flat') return 'estável';
  const word = direction === 'up' ? 'subindo' : 'caindo';
  if (changePct === null) return word;
  return `${word} ${nf(Math.abs(changePct), Math.abs(changePct) < 10 ? 1 : 0)} %`;
}
