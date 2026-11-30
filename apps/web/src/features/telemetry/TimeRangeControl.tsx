/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TimeRangeControl.tsx
 * @description Time window selector (1, 5 or 15 minutes) and the relative/absolute time axis switch.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { RangeId, TimeAxis } from '../../domain/telemetryPrefs';
import { SegmentedControl } from '../../ui';

export type { RangeId, TimeAxis };

export const RANGES: readonly { id: RangeId; label: string; ms: number }[] = [
  { id: '1m', label: '1 min', ms: 60_000 },
  { id: '5m', label: '5 min', ms: 300_000 },
  { id: '15m', label: '15 min', ms: 900_000 },
];

const RANGE_OPTIONS = RANGES.map((r) => ({ id: r.id, label: r.label, testId: `range-${r.id}` }));
const AXIS_OPTIONS = [
  { id: 'relative' as const, label: 'Relativo', testId: 'axis-relative' },
  { id: 'absolute' as const, label: 'Horário', testId: 'axis-absolute' },
];

export interface TimeRangeControlProps {
  value: RangeId;
  onChange(id: RangeId): void;
  axis: TimeAxis;
  onAxisChange(axis: TimeAxis): void;
}

export function TimeRangeControl({ value, onChange, axis, onAxisChange }: TimeRangeControlProps) {
  return (
    <>
      <SegmentedControl
        label="Janela de tempo"
        options={RANGE_OPTIONS}
        value={value}
        onChange={onChange}
      />
      <SegmentedControl
        label="Eixo de tempo"
        options={AXIS_OPTIONS}
        value={axis}
        onChange={onAxisChange}
      />
    </>
  );
}
