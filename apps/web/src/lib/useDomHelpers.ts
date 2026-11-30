/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useDomHelpers.ts
 * @description Small React hooks for the charts: element width (ResizeObserver) and a coarse ticking clock.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

/** Width in px of the referenced element; `fallback` where ResizeObserver is missing (jsdom). */
export function useElementWidth<T extends HTMLElement>(
  fallback = 640,
): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === 'undefined') return undefined;
    const apply = (w: number): void => {
      const rounded = Math.floor(w);
      if (rounded > 0) setWidth(rounded);
    };
    apply(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) apply(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Current time, refreshed every `everyMs` (one timer per caller, cleared on unmount). */
export function useNow(everyMs: number, now: () => number = Date.now): number {
  const [value, setValue] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setValue(now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs, now]);
  return value;
}
