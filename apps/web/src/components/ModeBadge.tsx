/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ModeBadge.tsx
 * @description Badge that states which delivery mode the page uses (polling or SSE events).
 *
 * Copyright (c) 2026 Leonardo Lima
 */

export type Mode = 'polling' | 'events';

export interface ModeBadgeProps {
  mode: Mode;
  intervalMs?: number;
}

export function ModeBadge({ mode, intervalMs }: ModeBadgeProps) {
  const label =
    mode === 'polling'
      ? `Modo A: polling${intervalMs === undefined ? '' : ` a cada ${intervalMs} ms`}`
      : 'Modo B: eventos (SSE)';
  return (
    <span className={`badge badge-${mode}`} data-testid="mode-badge" data-mode={mode}>
      {label}
    </span>
  );
}
