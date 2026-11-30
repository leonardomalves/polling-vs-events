/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        Icon.tsx
 * @description Icon primitive: wraps a lucide glyph with the standard size and stroke; decorative unless a label is given.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { IconComponent } from './types';

export interface IconProps {
  icon: IconComponent;
  size?: number;
  /** Accessible name; without it the icon is decorative (aria-hidden). */
  label?: string;
}

export function Icon({ icon: Glyph, size = 16, label }: IconProps) {
  if (label === undefined) {
    return <Glyph size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
  }
  return <Glyph size={size} strokeWidth={1.75} role="img" aria-label={label} />;
}
