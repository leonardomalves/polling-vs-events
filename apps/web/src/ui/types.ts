/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        types.ts
 * @description Shared types of the UI layer: state level, entity and icon component (no dependency on data layers).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { LucideIcon } from 'lucide-react';

/** State of an indicator; ok is the silent default, attention and critical are always shown with icon and text. */
export type Level = 'ok' | 'attention' | 'critical' | 'unknown';

/** Fixed entity colors: events use categorical series 1 (blue), polling series 2 (orange). */
export type Entity = 'events' | 'polling';

export type IconComponent = LucideIcon;

/** Attribute names accepted on table rows for tests and styling hooks. */
export type DataAttributes = Record<`data-${string}`, string | undefined>;
