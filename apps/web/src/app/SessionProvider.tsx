/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        SessionProvider.tsx
 * @description Session state of the shell, above the routed page: one telemetry collection with its view preferences and one demo load run, so neither is lost when the route changes; the history lives in memory only.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { describeSummary, LIMIT_HINT, MAX_DURATION_MS } from '../domain/demoLoad';
import {
  DEFAULT_PREFS,
  INDICATOR_END_MS,
  SUMMARY_MS,
  type DetailTabId,
  type RangeId,
  type TelemetryPrefs,
  type TimeAxis,
} from '../domain/telemetryPrefs';
import { config } from '../lib/config';
import {
  DEFAULT_LOAD_PREFS,
  DemoLoadSessionContext,
  TelemetrySessionContext,
  type DemoLoadSession,
  type LoadAnnouncement,
  type LoadPrefs,
  type TelemetrySession,
} from '../lib/session';
import { useDemoLoad } from '../lib/useDemoLoad';
import { useTelemetry } from '../lib/useTelemetry';

export interface SessionOptions {
  /** Test seams; the app passes nothing. */
  baseUrl?: string;
  intervalMs?: number;
  /** fetch of the demo load writes. */
  fetchFn?: typeof fetch;
  /** fetch of the telemetry scrapes (kept apart so a test can script each one). */
  telemetryFetchFn?: typeof fetch;
  now?: () => number;
}

export interface SessionProviderProps {
  options?: SessionOptions;
  children: ReactNode;
}

export function SessionProvider({ options, children }: SessionProviderProps) {
  const baseUrl = options?.baseUrl ?? config.apiBaseUrl;
  const intervalMs = options?.intervalMs ?? config.telemetryIntervalMs;
  const fetchFn = options?.fetchFn;

  // ---- telemetry: one collection for the whole session (paused is part of it) ----
  const feed = useTelemetry({
    url: `${baseUrl}/metrics`,
    intervalMs,
    ...(options?.telemetryFetchFn === undefined ? {} : { fetchFn: options.telemetryFetchFn }),
    ...(options?.now === undefined ? {} : { now: options.now }),
  });
  const [prefs, setPrefs] = useState<TelemetryPrefs>(DEFAULT_PREFS);
  const setRange = useCallback((range: RangeId) => setPrefs((p) => ({ ...p, range })), []);
  const setAxis = useCallback((axis: TimeAxis) => setPrefs((p) => ({ ...p, axis })), []);
  const setDetailTab = useCallback(
    (detailTab: DetailTabId) => setPrefs((p) => ({ ...p, detailTab })),
    [],
  );
  const telemetry = useMemo<TelemetrySession>(
    () => ({ feed, intervalMs, prefs, setRange, setAxis, setDetailTab }),
    [feed, intervalMs, prefs, setRange, setAxis, setDetailTab],
  );

  // ---- demo load: one run for the whole session ----
  const load = useDemoLoad({ baseUrl, ...(fetchFn === undefined ? {} : { fetchFn }) });
  const { running, summary, requested, limitHit } = load;
  const [announcement, setAnnouncement] = useState<LoadAnnouncement>({ seq: 0, text: '' });
  const [loadPrefs, setLoadPrefsState] = useState<LoadPrefs>(DEFAULT_LOAD_PREFS);
  const setLoadPrefs = useCallback(
    (change: Partial<LoadPrefs>) => setLoadPrefsState((p) => ({ ...p, ...change })),
    [],
  );
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [endedVisible, setEndedVisible] = useState(false);
  const [controlCount, setControlCount] = useState(0);
  const announce = useCallback(
    (text: string) => setAnnouncement((a) => ({ seq: a.seq + 1, text })),
    [],
  );

  // polite announcements only at the start, the end and on error, never per write and never because
  // a page mounted while a run was going on (a run that continues in the background says nothing)
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!running || wasRunning.current) return;
    wasRunning.current = true;
    announce(
      `Carga iniciada: ${requested} escritas por segundo, por até ${MAX_DURATION_MS / 1000} s.`,
    );
    setSummaryVisible(false);
    setEndedVisible(false);
  }, [running, requested, announce]);
  useEffect(() => {
    if (running && limitHit) announce(LIMIT_HINT); // latched by the planner: once per run
  }, [running, limitHit, announce]);
  useEffect(() => {
    if (summary === null) return undefined;
    wasRunning.current = false;
    announce(describeSummary(summary));
    setSummaryVisible(true);
    setEndedVisible(true);
    const summaryTimer = window.setTimeout(() => setSummaryVisible(false), SUMMARY_MS);
    const endedTimer = window.setTimeout(() => setEndedVisible(false), INDICATOR_END_MS);
    return () => {
      window.clearTimeout(summaryTimer);
      window.clearTimeout(endedTimer);
    };
  }, [summary, announce]);

  const registerControl = useCallback(() => {
    setControlCount((n) => n + 1);
    return () => setControlCount((n) => n - 1);
  }, []);

  const loadSession = useMemo<DemoLoadSession>(
    () => ({
      ...load,
      announcement,
      prefs: loadPrefs,
      setPrefs: setLoadPrefs,
      summaryVisible,
      endedVisible,
      registerControl,
      controlCount,
    }),
    [
      load,
      announcement,
      loadPrefs,
      setLoadPrefs,
      summaryVisible,
      endedVisible,
      registerControl,
      controlCount,
    ],
  );

  return (
    <TelemetrySessionContext.Provider value={telemetry}>
      <DemoLoadSessionContext.Provider value={loadSession}>
        {children}
      </DemoLoadSessionContext.Provider>
    </TelemetrySessionContext.Provider>
  );
}
