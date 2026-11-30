/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        prometheus.ts
 * @description Pure parser for the Prometheus text exposition format (HELP/TYPE, escaped labels, +Inf/NaN) and sample helpers.
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export type MetricType = 'counter' | 'gauge' | 'histogram' | 'summary' | 'untyped';

export type Labels = Readonly<Record<string, string>>;

export interface Sample {
  name: string;
  labels: Labels;
  value: number;
}

export interface Exposition {
  samples: Sample[];
  types: Readonly<Record<string, MetricType>>;
  help: Readonly<Record<string, string>>;
  /** Number of non-comment lines that could not be parsed (they are ignored). */
  skipped: number;
}

export type LabelFilter = (labels: Labels) => boolean;

const NAME_START = /[a-zA-Z_:]/;
const NAME_CHAR = /[a-zA-Z0-9_:]/;
const TYPES: readonly MetricType[] = ['counter', 'gauge', 'histogram', 'summary', 'untyped'];

/** Parses a sample value: decimal, +Inf, -Inf, Inf or NaN. Returns null for anything else. */
export function parseValue(token: string): number | null {
  const t = token.trim();
  if (t === '+Inf' || t === 'Inf') return Number.POSITIVE_INFINITY;
  if (t === '-Inf') return Number.NEGATIVE_INFINITY;
  if (t === 'NaN') return Number.NaN;
  if (t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  return Number(t);
}

function unescapeLabelValue(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    const next = raw.charAt(i);
    // backslash-n is a newline; backslash-backslash and backslash-quote map to themselves
    out += next === 'n' ? '\n' : next;
  }
  return out;
}

interface ParsedLine {
  name: string;
  labels: Record<string, string>;
  rest: string;
}

function parseSampleLine(line: string): ParsedLine | null {
  let i = 0;
  if (!NAME_START.test(line.charAt(0))) return null;
  while (i < line.length && NAME_CHAR.test(line.charAt(i))) i++;
  const name = line.slice(0, i);
  const labels: Record<string, string> = {};
  if (line.charAt(i) === '{') {
    i++;
    for (;;) {
      while (line.charAt(i) === ' ' || line.charAt(i) === ',') i++;
      if (line.charAt(i) === '}') {
        i++;
        break;
      }
      const start = i;
      while (i < line.length && NAME_CHAR.test(line.charAt(i))) i++;
      const key = line.slice(start, i);
      while (line.charAt(i) === ' ') i++;
      if (key === '' || line.charAt(i) !== '=') return null;
      i++;
      while (line.charAt(i) === ' ') i++;
      if (line.charAt(i) !== '"') return null;
      i++;
      let raw = '';
      for (;;) {
        if (i >= line.length) return null; // unterminated value
        const ch = line.charAt(i);
        if (ch === '\\') {
          raw += line.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (ch === '"') {
          i++;
          break;
        }
        raw += ch;
        i++;
      }
      labels[key] = unescapeLabelValue(raw);
    }
  }
  return { name, labels, rest: line.slice(i).trim() };
}

export function parseExposition(text: string): Exposition {
  const samples: Sample[] = [];
  const types: Record<string, MetricType> = {};
  const help: Record<string, string> = {};
  let skipped = 0;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      const m = /^#\s+(HELP|TYPE)\s+(\S+)\s*(.*)$/.exec(line);
      if (m === null) continue;
      const [, kind, name, rest] = m;
      if (name === undefined || rest === undefined) continue;
      if (kind === 'HELP') help[name] = rest;
      else {
        const type = rest.trim() as MetricType;
        if (TYPES.includes(type)) types[name] = type;
      }
      continue;
    }
    const parsed = parseSampleLine(line);
    if (parsed === null) {
      skipped++;
      continue;
    }
    // the value is the first token; an optional timestamp may follow
    const value = parseValue(parsed.rest.split(/\s+/)[0] ?? '');
    if (value === null) {
      skipped++;
      continue;
    }
    samples.push({ name: parsed.name, labels: parsed.labels, value });
  }
  return { samples, types, help, skipped };
}

/** Samples of a metric whose labels pass the filter (all of them without a filter). */
export function selectSamples(exp: Exposition, name: string, filter?: LabelFilter): Sample[] {
  return exp.samples.filter((s) => s.name === name && (filter === undefined || filter(s.labels)));
}

/** Sum over the matching series, ignoring NaN. Null when no series matches ("no data", never 0). */
export function sumSamples(exp: Exposition, name: string, filter?: LabelFilter): number | null {
  const found = selectSamples(exp, name, filter).filter((s) => !Number.isNaN(s.value));
  if (found.length === 0) return null;
  return found.reduce((acc, s) => acc + s.value, 0);
}

/** Value of a single series (first match), or null when absent or NaN. */
export function gaugeValue(exp: Exposition, name: string, filter?: LabelFilter): number | null {
  const found = selectSamples(exp, name, filter)[0];
  if (found === undefined || Number.isNaN(found.value)) return null;
  return found.value;
}
