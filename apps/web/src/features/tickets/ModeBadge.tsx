/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        ModeBadge.tsx
 * @description Badge that states which delivery mode the page uses (polling in orange, SSE events in blue).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Badge } from '../../ui';
import { MODE_COPY, type Mode } from './ticketsView';

export type { Mode };

export interface ModeBadgeProps {
  mode: Mode;
}

export function ModeBadge({ mode }: ModeBadgeProps) {
  return (
    <Badge entity={mode} data-testid="mode-badge" data-mode={mode}>
      {MODE_COPY[mode].short}
    </Badge>
  );
}
