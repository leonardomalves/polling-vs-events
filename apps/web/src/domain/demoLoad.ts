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
/**
 * Ceiling of the requested rate, in writes per second (the API has no rate limit: the limit is here).
 * The k6 run saturated the API at about 2,450 writes/s on the lab machine; the browser reaches less,
 * because HTTP/1.1 opens about 6 connections per origin, so the rate it really sends is measured and shown.
 */
export const MAX_CUSTOM_RATE = 2500;
/** The custom rate is an integer from this value to the ceiling. */
export const MIN_CUSTOM_RATE = 1;
/** Ceiling of one run, in milliseconds. */
export const MAX_DURATION_MS = 60_000;
/**
 * Requests in flight at once; beyond this a due write is dropped (and counted), never queued. Chosen from
 * measurements against the real API (see the notes of US-008): more than this does not raise the rate the
 * browser sends, it only keeps more requests waiting for one of its ~6 connections.
 */
export const MAX_IN_FLIGHT = 64;
/**
 * Safety ceiling of writes sent in one run: at 2,500/s the 60 s would be 150,000 tickets in the lab database.
 * The run ends by itself at this number, with the reason "limite de escritas".
 */
export const MAX_TOTAL_WRITES = 100_000;
/** Window of the moving average of the effective rate, in milliseconds. */
export const RATE_AVERAGE_MS = 2000;
/** The effective rate below this share of the requested one, for longer than HINT_AFTER_MS, shows the hint. */
export const LOW_RATE_SHARE = 0.8;
export const HINT_AFTER_MS = 3000;
/**
 * Longest catch-up after a stalled clock in a VISIBLE tab (a frozen page, a long task): older debt is
 * forgiven, not sent in a burst, so a stall never turns into a flood of writes.
 */
export const CATCH_UP_MS = 250;
/**
 * Longest catch-up in a HIDDEN tab. The browser throttles the timers of a hidden tab to 1 s or more, and
 * that delay is not a stall to forgive: the run is still going and its average must stay the requested
 * one, so on waking up the planner sends what became due. The debt is still bounded: it never exceeds
 * what the run itself would have produced (the duration ceiling), each wake-up sends at most the free
 * slots of the in-flight ceiling (what does not fit stays due, it is not dropped), and the ceilings of
 * rate and of total writes apply as always.
 */
export const HIDDEN_CATCH_UP_MS = MAX_DURATION_MS;
/** Consecutive failures (network or 5xx) that stop the run. */
export const MAX_CONSECUTIVE_ERRORS = 3;
/** Share of POST in the mix; the rest is PATCH. */
export const POST_SHARE = 0.7;

export type IntensityId = 'leve' | 'normal' | 'alta';

/**
 * Parses what was typed in the custom field: an integer from 1 to 2,500, nothing else (no decimals,
 * signs, exponents or blanks). A refused entry gives null.
 */
export function parseCustomRate(text: string): number | null {
  const clean = text.trim();
  if (!/^[0-9]{1,4}$/.test(clean)) return null;
  const value = Number(clean);
  return value >= MIN_CUSTOM_RATE && value <= MAX_CUSTOM_RATE ? value : null;
}

export const INTENSITIES: readonly { id: IntensityId; label: string; perSecond: number }[] = [
  { id: 'leve', label: 'Leve', perSecond: 2 },
  { id: 'normal', label: 'Normal', perSecond: 5 },
  { id: 'alta', label: 'Alta', perSecond: 15 },
];
export const DEFAULT_INTENSITY: IntensityId = 'normal';

export type StopReason = 'finished' | 'stopped' | 'errors' | 'unmounted' | 'limit';

export type DemoWrite =
  | { kind: 'post'; seq: number; title: string; priority: 'low' | 'normal' | 'high' }
  | { kind: 'patch'; seq: number; id: string; field: 'priority' | 'description'; value: string };

export interface DemoSummary {
  /** Writes the browser sent (attempts, whatever the answer). */
  sent: number;
  failed: number;
  /** Due writes that the browser could not send (too many in flight): counted, never queued. */
  dropped: number;
  reason: StopReason;
  /** The requested rate (already clamped) and the rate really sent over the whole run, per second. */
  requested: number;
  effective: number;
  elapsedMs: number;
}

export interface DemoLoadOptions {
  perSecond: number;
  durationMs?: number;
  /** Clock in ms, injectable so the tests need no timers. */
  now: () => number;
  /** Overrides of the ceilings, for tests and measurements. */
  maxInFlight?: number;
  maxTotal?: number;
  /** Uniform random in [0, 1), injectable so the mix is reproducible. */
  random: () => number;
  /** True while the tab is hidden (document.visibilityState), injectable; default: always visible. */
  isHidden?: () => boolean;
}

export const PRIORITIES: readonly ('low' | 'normal' | 'high')[] = ['low', 'normal', 'high'];

/** The effective rate: the requested one, never above the ceiling and never below zero. */
export function effectiveRate(perSecond: number): number {
  if (!Number.isFinite(perSecond) || perSecond <= 0) return 0;
  return Math.min(perSecond, MAX_CUSTOM_RATE);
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
  /** Ends the run on request (user, unmount). A hidden tab does not stop it. */
  stop(reason: Exclude<StopReason, 'finished' | 'errors' | 'limit'>): void;
  /** The requested rate after clamping, and the rate sent over the last ~2 s (null until 2 s of run). */
  requestedRate(): number;
  liveRate(): number | null;
  /** True once the effective rate stayed under 80% of the requested for more than 3 s (latched for the run). */
  limitReached(): boolean;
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
  let endedAt: number | null = rate === 0 ? startedAt : null;
  const maxInFlight = options.maxInFlight ?? MAX_IN_FLIGHT;
  const maxTotal = options.maxTotal ?? MAX_TOTAL_WRITES;
  const isHidden = options.isHidden ?? ((): boolean => false);
  // the previous pacing call ran in a hidden tab: the first visible call still recovers what came due
  let wasHidden = false;
  const sends: { t: number; n: number }[] = [];
  let lowSince: number | null = null;
  let hint = false;
  const end = (why: StopReason): void => {
    if (reason !== null) return;
    reason = why;
    endedAt = options.now();
  };

  /** Writes sent in the last RATE_AVERAGE_MS per second; null while the run is younger than the window. */
  const moving = (): number | null => {
    const t = elapsed();
    if (t < RATE_AVERAGE_MS) return null;
    const now = startedAt + t;
    let n = 0;
    for (const s of sends) if (s.t > now - RATE_AVERAGE_MS) n += s.n;
    return n / (RATE_AVERAGE_MS / 1000);
  };

  const elapsed = (): number => Math.max(0, (endedAt ?? options.now()) - startedAt);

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
        end('finished');
        return [];
      }
      const now = startedAt + t;
      // writes due by now at the paced rate, minus the ones already issued or dropped
      let due = Math.floor((t / 1000) * rate) + 1 - issued;
      // Hidden tab (or the first call after one): the delay is the browser throttling the timer, so the
      // debt is recovered (bounded by HIDDEN_CATCH_UP_MS) and what the in-flight ceiling cannot take now
      // stays due. Visible tab: a stalled clock never turns into an endless debt; the catch-up is bounded
      // and the rest is forgiven, so there is no burst and no growing backlog.
      const hidden = isHidden();
      const recover = hidden || wasHidden;
      wasHidden = hidden;
      const cap = Math.ceil((rate * (recover ? HIDDEN_CATCH_UP_MS : CATCH_UP_MS)) / 1000) + 1;
      if (due > cap) {
        issued += due - cap;
        due = cap;
      }
      const out: DemoWrite[] = [];
      let open = inFlight;
      for (let i = 0; i < due; i++) {
        if (sent >= maxTotal) {
          end('limit');
          break;
        }
        if (open >= maxInFlight) {
          if (recover) break; // no free slot now: the write stays due for the next wake-up
          issued += 1;
          dropped += 1; // what the browser cannot send is counted and thrown away, never queued
          continue;
        }
        issued += 1;
        open += 1;
        sent += 1;
        out.push(plan());
      }
      if (sent >= maxTotal) end('limit');
      if (out.length > 0) sends.push({ t: now, n: out.length });
      while (sends.length > 0 && (sends[0] as { t: number }).t <= now - RATE_AVERAGE_MS)
        sends.shift();
      const m = moving();
      if (m !== null) {
        if (m < LOW_RATE_SHARE * rate) lowSince ??= now;
        else lowSince = null;
        if (lowSince !== null && now - lowSince > HINT_AFTER_MS) hint = true;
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
      if (consecutive >= MAX_CONSECUTIVE_ERRORS) end('errors');
    },
    stop(why) {
      end(why);
    },
    requestedRate: () => rate,
    liveRate: moving,
    limitReached: () => hint,
    isRunning: () => reason === null,
    remainingMs: () => (reason === null ? Math.max(0, duration - elapsed()) : 0),
    progress: () => Math.min(1, elapsed() / duration),
    summary: () =>
      reason === null
        ? null
        : {
            sent,
            failed,
            dropped,
            reason,
            requested: rate,
            effective: elapsed() > 0 ? sent / (elapsed() / 1000) : 0,
            elapsedMs: elapsed(),
          },
  };
}

const REASON_TEXT: Record<StopReason, string | null> = {
  finished: null,
  stopped: null,
  errors: `parada após ${MAX_CONSECUTIVE_ERRORS} erros seguidos`,
  unmounted: 'cancelada',
  limit: `encerrada no limite de ${new Intl.NumberFormat('pt-BR').format(MAX_TOTAL_WRITES)} escritas`,
};

const REASON_LEAD: Record<StopReason, string> = {
  finished: 'Carga concluída',
  stopped: 'Carga interrompida',
  errors: 'Carga parada',
  unmounted: 'Carga cancelada',
  limit: 'Carga encerrada',
};

const pt = (n: number): string => new Intl.NumberFormat('pt-BR').format(n);

/** "1.740 enviadas", the count of writes sent, for short lines. */
export function formatSent(summary: DemoSummary): string {
  return `${pt(summary.sent)} enviadas`;
}

/** Rates read as whole numbers from 10/s up and with one decimal below that. */
export function formatRate(perSecond: number): string {
  return perSecond >= 10
    ? pt(Math.round(perSecond))
    : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(
        perSecond,
      );
}

/** The visible summary: "pedido 1.000/s · efetivo 870/s · 1.740 enviadas · 12 descartadas · 0 com erro". */
export function summaryLine(summary: DemoSummary): string {
  const why = REASON_TEXT[summary.reason];
  const facts = `pedido ${formatRate(summary.requested)}/s · efetivo ${formatRate(summary.effective)}/s · ${pt(summary.sent)} enviadas · ${pt(summary.dropped)} descartadas · ${pt(summary.failed)} com erro`;
  return why === null ? facts : `${why} · ${facts}`;
}

/** The first words of the outcome ("Carga concluída"), for the short line of the header indicator. */
export function outcomeLead(summary: DemoSummary): string {
  return REASON_LEAD[summary.reason];
}

/** The sentence for the live region and the tooltip: the reason first, then the facts. */
export function describeSummary(summary: DemoSummary): string {
  return `${REASON_LEAD[summary.reason]}: ${summaryLine(summary)}.`;
}

/** The hint shown once per run when the browser or the API cannot keep up with the request. */
export const LIMIT_HINT =
  'O navegador ou a API chegou ao limite; para taxas altas use o k6-compare.';

/** "42 s" left, rounded up. */
export function formatRemaining(ms: number): string {
  return `${Math.ceil(Math.max(0, ms) / 1000)} s`;
}
