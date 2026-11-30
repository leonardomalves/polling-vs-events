/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDomHelpers.ts
 * @description Small React hook: a coarse ticking clock (element measuring lives in ui/hooks/useElementSize).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useState } from 'react';

/** Current time, refreshed every `everyMs` (one timer per caller, cleared on unmount). */
export function useNow(everyMs: number, now: () => number = Date.now): number {
  const [value, setValue] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setValue(now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs, now]);
  return value;
}

/** Samples `read()` every `everyMs` and keeps the last `length` values (oldest first), for sparklines. */
export function useSampledSeries(read: () => number, everyMs = 1000, length = 60): number[] {
  const [values, setValues] = useState<number[]>([]);
  useEffect(() => {
    const id = setInterval(() => {
      setValues((current) => [...current.slice(-(length - 1)), read()]);
    }, everyMs);
    return () => clearInterval(id);
  }, [read, everyMs, length]);
  return values;
}
