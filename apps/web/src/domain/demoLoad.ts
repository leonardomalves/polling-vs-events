/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        demoLoad.ts
 * @description Demo load planner: pure pacing and mix of real writes (70% POST, 30% PATCH on tickets of this run), with hard ceilings on rate, duration and requests in flight, and the stop rule after consecutive errors.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
/** Ceiling of the effective rate, in writes per second (the API has no rate limit: the limit is here). */
export const MAX_RATE_PER_SECOND = 100;
/** The custom rate is an integer from this value to the ceiling. */
export const MIN_CUSTOM_RATE = 1;
/** Ceiling of one run, in milliseconds. */
export const MAX_DURATION_MS = 60_000;
/** Requests in flight at once; beyond this a due write is dropped instead of queued. */
export const MAX_IN_FLIGHT = 8;
/** Consecutive failures (network or 5xx) that stop the run. */
export const MAX_CONSECUTIVE_ERRORS = 3;
/** Share of POST in the mix; the rest is PATCH. */
export const POST_SHARE = 0.7;

export type IntensityId = 'leve' | 'normal' | 'alta';

/**
 * Parses what was typed in the custom field: an integer from 1 to 100, nothing else (no decimals,
 * signs, exponents or blanks). A refused entry gives null.
 */
export function parseCustomRate(text: string): number | null {
  const clean = text.trim();
  if (!/^[0-9]{1,4}$/.test(clean)) return null;
  const value = Number(clean);
  return value >= MIN_CUSTOM_RATE && value <= MAX_RATE_PER_SECOND ? value : null;
}

export const INTENSITIES: readonly { id: IntensityId; label: string; perSecond: number }[] = [
  { id: 'leve', label: 'Leve', perSecond: 2 },
  { id: 'normal', label: 'Normal', perSecond: 5 },
  { id: 'alta', label: 'Alta', perSecond: 15 },
];
export const DEFAULT_INTENSITY: IntensityId = 'normal';

export type StopReason = 'finished' | 'stopped' | 'errors' | 'hidden' | 'unmounted';

export type DemoWrite =
  | { kind: 'post'; seq: number; title: string; priority: 'low' | 'normal' | 'high' }
  | { kind: 'patch'; seq: number; id: string; field: 'priority' | 'description'; value: string };

export interface DemoSummary {
  sent: number;
  failed: number;
  dropped: number;
  reason: StopReason;
}

export interface DemoLoadOptions {
  perSecond: number;
  durationMs?: number;
  /** Clock in ms, injectable so the tests need no timers. */
  now: () => number;
  /** Uniform random in [0, 1), injectable so the mix is reproducible. */
  random: () => number;
}

export const PRIORITIES: readonly ('low' | 'normal' | 'high')[] = ['low', 'normal', 'high'];

/** The effective rate: the requested one, never above the ceiling and never below zero. */
export function effectiveRate(perSecond: number): number {
  if (!Number.isFinite(perSecond) || perSecond <= 0) return 0;
  return Math.min(perSecond, MAX_RATE_PER_SECOND);
}

/** The effective duration: never above the ceiling. */
export function effectiveDuration(durationMs: number | undefined): number {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs <= 0) {
    return MAX_DURATION_MS;
  }
  return Math.min(durationMs, MAX_DURATION_MS);
}

export interface DemoLoad {
  /** Writes that are due now. `inFlight` is the number of requests still open; due writes beyond the cap are dropped. */
  next(inFlight: number): DemoWrite[];
  /** Reports the outcome of one write; a created ticket id feeds the later PATCHes. */
  report(write: DemoWrite, outcome: { ok: true; id?: string } | { ok: false }): void;
  /** Ends the run on request (user, hidden tab, unmount). */
  stop(reason: Exclude<StopReason, 'finished' | 'errors'>): void;
  isRunning(): boolean;
  /** Milliseconds left, and the share (0 to 1) of the time already spent. */
  remainingMs(): number;
  progress(): number;
  summary(): DemoSummary | null;
}

export function createDemoLoad(options: DemoLoadOptions): DemoLoad {
  const rate = effectiveRate(options.perSecond);
  const duration = effectiveDuration(options.durationMs);
  const startedAt = options.now();
  const ids: string[] = [];
  let issued = 0;
  let seq = 0;
  let sent = 0;
  let failed = 0;
  let dropped = 0;
  let consecutive = 0;
  let reason: StopReason | null = rate === 0 ? 'stopped' : null;

  const elapsed = (): number => Math.max(0, options.now() - startedAt);

  const plan = (): DemoWrite => {
    seq += 1;
    const wantsPost = options.random() < POST_SHARE;
    const target = ids[Math.floor(options.random() * ids.length)];
    if (wantsPost || target === undefined) {
      const priority = PRIORITIES[Math.floor(options.random() * PRIORITIES.length)] ?? 'normal';
      return { kind: 'post', seq, title: `Carga de demonstração ${seq}`, priority };
    }
    if (options.random() < 0.5) {
      const priority = PRIORITIES[Math.floor(options.random() * PRIORITIES.length)] ?? 'normal';
      return { kind: 'patch', seq, id: target, field: 'priority', value: priority };
    }
    return {
      kind: 'patch',
      seq,
      id: target,
      field: 'description',
      value: `Atualizado pela carga de demonstração (${seq})`,
    };
  };

  return {
    next(inFlight) {
      if (reason !== null) return [];
      const t = elapsed();
      if (t >= duration) {
        reason = 'finished';
        return [];
      }
      // writes due by now at the paced rate, minus the ones already issued or dropped
      const due = Math.floor((t / 1000) * rate) + 1 - issued;
      const out: DemoWrite[] = [];
      let open = inFlight;
      for (let i = 0; i < due; i++) {
        issued += 1;
        if (open >= MAX_IN_FLIGHT) {
          dropped += 1;
          continue;
        }
        open += 1;
        sent += 1;
        out.push(plan());
      }
      return out;
    },
    report(write, outcome) {
      if (outcome.ok) {
        consecutive = 0;
        if (write.kind === 'post' && outcome.id !== undefined) ids.push(outcome.id);
        return;
      }
      failed += 1;
      consecutive += 1;
      if (consecutive >= MAX_CONSECUTIVE_ERRORS && reason === null) reason = 'errors';
    },
    stop(why) {
      if (reason === null) reason = why;
    },
    isRunning: () => reason === null,
    remainingMs: () => (reason === null ? Math.max(0, duration - elapsed()) : 0),
    progress: () => Math.min(1, elapsed() / duration),
    summary: () => (reason === null ? null : { sent, failed, dropped, reason }),
  };
}

const REASON_TEXT: Record<StopReason, string> = {
  finished: 'Carga concluída',
  stopped: 'Carga interrompida',
  errors: `Carga parada após ${MAX_CONSECUTIVE_ERRORS} erros seguidos`,
  hidden: 'Carga parada porque a aba ficou oculta',
  unmounted: 'Carga cancelada',
};

/** "Carga concluída: 120 escritas enviadas, 0 com erro." */
export function describeSummary(summary: DemoSummary): string {
  const n = summary.sent;
  const text = `${REASON_TEXT[summary.reason]}: ${n} ${n === 1 ? 'escrita enviada' : 'escritas enviadas'}, ${summary.failed} com erro`;
  return summary.dropped > 0 ? `${text}, ${summary.dropped} descartadas por lentidão.` : `${text}.`;
}

/** "42 s" left, rounded up. */
export function formatRemaining(ms: number): string {
  return `${Math.ceil(Math.max(0, ms) / 1000)} s`;
}
