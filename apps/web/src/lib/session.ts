/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        session.ts
 * @description Session contexts: the single telemetry collection and the single demo load run that outlive route changes, with the hooks the pages read them through.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { createContext, useContext, useEffect } from 'react';
import type { TelemetryPrefs, RangeId, TimeAxis, DetailTabId } from '../domain/telemetryPrefs';
import { DEFAULT_INTENSITY, INTENSITIES, type IntensityId } from '../domain/demoLoad';
import type { DemoLoadControls } from './useDemoLoad';
import type { TelemetryFeed } from './useTelemetry';

export interface TelemetrySession {
  /** The one collection of GET /metrics of the app, running from the first render of the shell. */
  feed: TelemetryFeed;
  /** Collection interval of the session, in ms. */
  intervalMs: number;
  prefs: TelemetryPrefs;
  setRange(range: RangeId): void;
  setAxis(axis: TimeAxis): void;
  setDetailTab(tab: DetailTabId): void;
}

export type LoadChoice = IntensityId | 'custom';

/** What the user picked in the load control; lives in the session so it survives route changes. */
export interface LoadPrefs {
  choice: LoadChoice;
  /** Last rate chosen (the first value of the custom field). */
  lastRate: number;
  /** Last VALID text of the custom field (an invalid text in the middle of editing is not kept). */
  customText: string;
}

const DEFAULT_RATE = INTENSITIES.find((i) => i.id === DEFAULT_INTENSITY)?.perSecond ?? 5;
export const DEFAULT_LOAD_PREFS: LoadPrefs = {
  choice: DEFAULT_INTENSITY,
  lastRate: DEFAULT_RATE,
  customText: String(DEFAULT_RATE),
};

export interface LoadAnnouncement {
  /** Changes with every announcement, so a control that mounts later can tell a new one from an old one. */
  seq: number;
  text: string;
}

export interface DemoLoadSession extends DemoLoadControls {
  announcement: LoadAnnouncement;
  prefs: LoadPrefs;
  setPrefs(change: Partial<LoadPrefs>): void;
  /** The summary of the last run is on screen in the control (a few seconds after the end). */
  summaryVisible: boolean;
  /** The header indicator still shows the run that just ended (shorter than the summary). */
  endedVisible: boolean;
  /** A control that holds the live region registers itself; the header announces only when none does. */
  registerControl(): () => void;
  controlCount: number;
}

export const TelemetrySessionContext = createContext<TelemetrySession | null>(null);
export const DemoLoadSessionContext = createContext<DemoLoadSession | null>(null);

export function useTelemetrySession(): TelemetrySession {
  const value = useContext(TelemetrySessionContext);
  if (value === null) throw new Error('useTelemetrySession needs the SessionProvider');
  return value;
}

export function useDemoLoadSession(): DemoLoadSession {
  const value = useContext(DemoLoadSessionContext);
  if (value === null) throw new Error('useDemoLoadSession needs the SessionProvider');
  return value;
}

/** Called by a mounted control: while it is there it owns the polite live region. */
export function useRegisterLoadControl(): void {
  const { registerControl } = useDemoLoadSession();
  useEffect(() => registerControl(), [registerControl]);
}
