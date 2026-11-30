/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        theme.ts
 * @description Theme preference: stored choice (localStorage) over prefers-color-scheme, applied as data-theme on the html element.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { useCallback, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

/** Same key as public/theme-init.js, which applies the saved theme before the first paint. */
export const THEME_STORAGE_KEY = 'pve-theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

function readStored(): Theme | null {
  try {
    const value = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  if (typeof globalThis.matchMedia !== 'function') return 'light';
  return globalThis.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

/** The theme in effect: the explicit attribute (set by the init script or the toggle), else the system one. */
export function currentTheme(root: HTMLElement = document.documentElement): Theme {
  const attr = root.getAttribute('data-theme');
  return isTheme(attr) ? attr : systemTheme();
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

export function setTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.setAttribute('data-theme', theme);
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // storage blocked: the choice still applies to this page view
  }
  notify();
}

/** Applies the stored choice when the init script has not (for example in tests); no-op without one. */
export function syncStoredTheme(root: HTMLElement = document.documentElement): void {
  const stored = readStored();
  if (stored !== null) root.setAttribute('data-theme', stored);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media =
    typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(DARK_QUERY) : null;
  media?.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener('change', listener);
  };
}

export function useTheme(): { theme: Theme; toggle(): void } {
  const theme = useSyncExternalStore(
    subscribe,
    () => currentTheme(),
    () => 'light' as Theme,
  );
  const toggle = useCallback(() => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'), []);
  return { theme, toggle };
}
