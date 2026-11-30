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
export type RangeId = '1m' | '5m' | '15m';
export type TimeAxis = 'relative' | 'absolute';

export const RANGES: readonly { id: RangeId; label: string; ms: number }[] = [
  { id: '1m', label: '1 min', ms: 60_000 },
  { id: '5m', label: '5 min', ms: 300_000 },
  { id: '15m', label: '15 min', ms: 900_000 },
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
      <div className="control-group" role="group" aria-label="Janela de tempo">
        <span className="control-label" aria-hidden="true">
          Janela
        </span>
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className="seg"
            aria-pressed={value === r.id}
            onClick={() => onChange(r.id)}
            data-testid={`range-${r.id}`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="control-group" role="group" aria-label="Eixo de tempo">
        <span className="control-label" aria-hidden="true">
          Eixo
        </span>
        {(['relative', 'absolute'] as const).map((a) => (
          <button
            key={a}
            type="button"
            className="seg"
            aria-pressed={axis === a}
            onClick={() => onAxisChange(a)}
            data-testid={`axis-${a}`}
          >
            {a === 'relative' ? 'Relativo' : 'Horário'}
          </button>
        ))}
      </div>
    </>
  );
}
