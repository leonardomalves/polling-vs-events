/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        useElementSize.ts
 * @description Measures the width and height of an element with ResizeObserver; falls back to fixed sizes where it is missing (jsdom).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

export interface ElementSize {
  width: number;
  height: number;
}

export function useElementSize<T extends HTMLElement>(
  fallback: ElementSize = { width: 640, height: 224 },
): [RefObject<T | null>, ElementSize] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<ElementSize>(fallback);
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof ResizeObserver === 'undefined') return undefined;
    const apply = (w: number, h: number): void => {
      const width = Math.floor(w);
      const height = Math.floor(h);
      if (width <= 0 || height <= 0) return;
      setSize((cur) => (cur.width === width && cur.height === height ? cur : { width, height }));
    };
    const box = el.getBoundingClientRect();
    apply(box.width, box.height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) apply(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}
