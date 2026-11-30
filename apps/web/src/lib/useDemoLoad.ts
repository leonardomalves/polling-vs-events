/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDemoLoad.ts
 * @description Runs the demo load: real writes to the API paced by the domain planner, through a client with no request counter, cancelled by an AbortController on stop or unmount; a hidden tab does not stop it (the planner recovers the throttled timer).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDemoLoad,
  type DemoLoad,
  type DemoSummary,
  type DemoWrite,
} from '../domain/demoLoad';

export interface DemoLoadState {
  running: boolean;
  /** Milliseconds left while running. */
  remainingMs: number;
  /** The requested rate (clamped) and the rate sent over the last ~2 s (null in the first 2 s). */
  requested: number;
  effective: number | null;
  /** The effective rate stayed under 80% of the requested for over 3 s (latched for the run). */
  limitHit: boolean;
  /** 0 to 1 while running. */
  progress: number;
  /** Result of the last run; null before the first one and while running. */
  summary: DemoSummary | null;
}

export interface DemoLoadOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  /** Pacing tick, in ms (small, so that high rates are paced finely). */
  tickMs?: number;
  /** The display refreshes at most this often, in ms. */
  displayMs?: number;
}

export interface DemoLoadControls extends DemoLoadState {
  /** Starts a run at `perSecond` writes per second (the domain clamps it to its ceiling). */
  start(perSecond: number): void;
  stop(): void;
}

const isHidden = (): boolean =>
  typeof document !== 'undefined' && document.visibilityState === 'hidden';

const JSON_UTF8 = { 'content-type': 'application/json; charset=utf-8', accept: 'application/json' };

/** One write. Returns the id of a created ticket; throws on a network error or a 5xx answer. */
async function send(
  write: DemoWrite,
  baseUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<string | undefined> {
  const isPost = write.kind === 'post';
  const url = isPost ? `${baseUrl}/tickets` : `${baseUrl}/tickets/${write.id}`;
  const body = isPost
    ? {
        title: write.title,
        description: 'Criado pela carga de demonstração.',
        priority: write.priority,
      }
    : { [write.field]: write.value };
  const res = await fetchFn(url, {
    method: isPost ? 'POST' : 'PATCH',
    headers: JSON_UTF8,
    body: JSON.stringify(body),
    signal,
  });
  if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
  if (!isPost || !res.ok) return undefined; // a 4xx is not a server failure: it does not stop the run
  const created: unknown = await res.json();
  const id =
    typeof created === 'object' && created !== null ? (created as { id?: unknown }).id : undefined;
  return typeof id === 'string' ? id : undefined;
}

export function useDemoLoad(options: DemoLoadOptions): DemoLoadControls {
  const { baseUrl, tickMs = 25, displayMs = 250 } = options;
  const fetchRef = useRef(options.fetchFn);
  fetchRef.current = options.fetchFn;
  const [state, setState] = useState<DemoLoadState>({
    running: false,
    remainingMs: 0,
    requested: 0,
    effective: null,
    limitHit: false,
    progress: 0,
    summary: null,
  });
  const run = useRef<{
    load: DemoLoad;
    controller: AbortController;
    timer: number;
    pace: () => void;
  } | null>(null);

  const finish = useCallback((): void => {
    const current = run.current;
    if (current === null) return;
    window.clearInterval(current.timer);
    current.controller.abort();
    run.current = null;
    setState({
      running: false,
      remainingMs: 0,
      requested: current.load.requestedRate(),
      effective: null,
      limitHit: false,
      progress: 1,
      summary: current.load.summary(),
    });
  }, []);

  const stopWith = useCallback(
    (reason: 'stopped' | 'unmounted'): void => {
      run.current?.load.stop(reason);
      finish();
    },
    [finish],
  );

  const start = useCallback(
    (perSecond: number): void => {
      if (run.current !== null) return; // one run at a time
      const load = createDemoLoad({ perSecond, now: Date.now, random: Math.random, isHidden });
      const controller = new AbortController();
      let inFlight = 0;
      let shownAt = 0;
      const doFetch = (i: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
        (fetchRef.current ?? fetch)(i, init);
      const pace = (): void => {
        for (const write of load.next(inFlight)) {
          inFlight += 1;
          send(write, baseUrl, doFetch, controller.signal)
            .then((id) => load.report(write, id === undefined ? { ok: true } : { ok: true, id }))
            .catch(() => {
              if (!controller.signal.aborted) load.report(write, { ok: false });
            })
            .finally(() => {
              inFlight -= 1;
              // a hidden tab has a throttled timer: the answer of a request wakes the page up, and
              // that is when the planner hands out what is still due (bounded by the free slots)
              if (isHidden() && run.current?.load === load) pace();
            });
        }
        if (!load.isRunning()) finish();
        else if (Date.now() - shownAt >= displayMs) {
          shownAt = Date.now();
          setState({
            running: true,
            remainingMs: load.remainingMs(),
            requested: load.requestedRate(),
            effective: load.liveRate(),
            limitHit: load.limitReached(),
            progress: load.progress(),
            summary: null,
          });
        }
      };
      const timer = window.setInterval(pace, tickMs);
      run.current = { load, controller, timer, pace };
      pace();
    },
    [baseUrl, finish, tickMs, displayMs],
  );

  useEffect(() => {
    // decision: a hidden tab does NOT stop the run. The browser throttles its timer (1 s or more), and
    // the planner recovers that delay, so the average stays the requested one. Changing visibility paces
    // at once, so the planner sees the hidden state (and the first visible call after it recovers too).
    const onVisibility = (): void => run.current?.pace();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      const current = run.current;
      if (current !== null) {
        window.clearInterval(current.timer);
        current.controller.abort();
        run.current = null;
      }
    };
  }, []);

  const stop = useCallback(() => stopWith('stopped'), [stopWith]);
  return useMemo(() => ({ ...state, start, stop }), [state, start, stop]);
}
