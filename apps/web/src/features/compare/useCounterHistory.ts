/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useCounterHistory.ts
 * @description Samples the totals of the two request counters once per second, so the compare page can chart accumulated requests over time.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useState } from 'react';
import type { RequestCounter } from '../../lib/requestCounter';

export interface CounterHistory {
  times: number[];
  polling: number[];
  events: number[];
}

/** Longest history kept: 5 minutes at one sample per second. */
export const HISTORY_LENGTH = 300;

/** Appends one sample, dropping the oldest beyond `length`. Pure, so it is tested without timers. */
export function appendSample(
  history: CounterHistory,
  sample: { t: number; polling: number; events: number },
  length = HISTORY_LENGTH,
): CounterHistory {
  const keep = (values: number[], value: number): number[] => [
    ...values.slice(-(length - 1)),
    value,
  ];
  return {
    times: keep(history.times, sample.t),
    polling: keep(history.polling, sample.polling),
    events: keep(history.events, sample.events),
  };
}

export function useCounterHistory(
  polling: RequestCounter,
  events: RequestCounter,
  everyMs = 1000,
): CounterHistory {
  const [history, setHistory] = useState<CounterHistory>({ times: [], polling: [], events: [] });
  useEffect(() => {
    const take = (): void =>
      setHistory((current) =>
        appendSample(current, {
          t: Date.now(),
          polling: polling.getSnapshot().total,
          events: events.getSnapshot().total,
        }),
      );
    take();
    const id = setInterval(take, everyMs);
    return () => clearInterval(id);
  }, [polling, events, everyMs]);
  return history;
}
