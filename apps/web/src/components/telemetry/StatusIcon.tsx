/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        StatusIcon.tsx
 * @description Decorative state icons (check, triangle, octagon, dash); each shape differs so state never relies on color alone.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { Level } from '../../domain/thresholds';

export function StatusIcon({ level }: { level: Level }) {
  return (
    <svg
      className={`status-icon level-${level}`}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      {level === 'ok' ? (
        <>
          <circle cx="8" cy="8" r="7" className="icon-fill" />
          <path d="M4.5 8.3l2.4 2.4 4.6-5" className="icon-mark" />
        </>
      ) : level === 'attention' ? (
        <>
          <path d="M8 1.5l7 12.5H1z" className="icon-fill" />
          <path d="M8 6v3.6M8 11.6v.9" className="icon-mark" />
        </>
      ) : level === 'critical' ? (
        <>
          <path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z" className="icon-fill" />
          <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" className="icon-mark" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="7" className="icon-ring" />
          <path d="M5 8h6" className="icon-mark-muted" />
        </>
      )}
    </svg>
  );
}

export function TrendIcon({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  return (
    <svg
      className="trend-icon"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
    >
      {direction === 'up' ? (
        <path d="M6 10V2M2.5 5.5L6 2l3.5 3.5" />
      ) : direction === 'down' ? (
        <path d="M6 2v8M2.5 6.5L6 10l3.5-3.5" />
      ) : (
        <path d="M2 6h8M7 3l3 3-3 3" />
      )}
    </svg>
  );
}
