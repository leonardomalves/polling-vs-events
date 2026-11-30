/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        DetailsPanel.tsx
 * @description Details panel of the telemetry page: four tabs (latency, errors, saturation, events), each with its chart and a short list of readings, scrolling inside when the screen is low.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import type { ReactNode } from 'react';
import type { TelemetryPoint } from '../../domain/telemetry';
import { isDetailTab, type DetailTabId } from '../../domain/telemetryPrefs';
import { MetricList, MetricRow, Tabs, type TabItem } from '../../ui';
import styles from './DetailsPanel.module.css';
import {
  ErrorsChart,
  EventsChart,
  LatencyDistribution,
  SaturationChart,
  type ChartContext,
} from './TelemetryCharts';
import { DETAIL_TABS, buildDetailRows } from './telemetryView';

export interface DetailsPanelProps {
  points: readonly TelemetryPoint[];
  view: readonly TelemetryPoint[];
  common: ChartContext;
  rangeLabel: string;
  stale: boolean;
  /** Selected tab, kept by the session so it survives a route change. */
  tab: DetailTabId;
  onTabChange(tab: DetailTabId): void;
}

function Pane({
  tab,
  points,
  stale,
  children,
  tall = false,
}: {
  tab: DetailTabId;
  points: readonly TelemetryPoint[];
  stale: boolean;
  children: ReactNode;
  tall?: boolean;
}) {
  const label = DETAIL_TABS.find((t) => t.id === tab)?.label ?? tab;
  return (
    <div
      className={styles['pane']}
      role="region"
      aria-label={`Detalhes de ${label}`}
      tabIndex={0}
      data-stale={stale ? 'true' : undefined}
    >
      <div className={styles['charts']} data-tall={tall ? 'true' : undefined}>
        {children}
      </div>
      <MetricList label={`Leituras de ${label}`}>
        {buildDetailRows(tab, points).map((row) => (
          <MetricRow
            key={row.id}
            label={row.label}
            value={stale ? 'desatualizado' : row.value}
            testId={`detail-${row.id}`}
            {...(row.hint === undefined ? {} : { title: row.hint })}
          />
        ))}
      </MetricList>
    </div>
  );
}

export function DetailsPanel({
  points,
  view,
  common,
  rangeLabel,
  stale,
  tab,
  onTabChange,
}: DetailsPanelProps) {
  const items: TabItem[] = [
    {
      id: 'latency',
      label: 'Latência',
      testId: 'details-latency',
      panel: (
        <Pane tab="latency" points={points} stale={stale} tall>
          <LatencyDistribution view={view} rangeLabel={rangeLabel} />
        </Pane>
      ),
    },
    {
      id: 'errors',
      label: 'Erros',
      testId: 'details-errors',
      panel: (
        <Pane tab="errors" points={points} stale={stale}>
          <ErrorsChart view={view} common={common} />
        </Pane>
      ),
    },
    {
      id: 'saturation',
      label: 'Saturação',
      testId: 'details-saturation',
      panel: (
        <Pane tab="saturation" points={points} stale={stale}>
          <SaturationChart view={view} common={common} />
        </Pane>
      ),
    },
    {
      id: 'events',
      label: 'Eventos',
      testId: 'details-events',
      panel: (
        <Pane tab="events" points={points} stale={stale}>
          <EventsChart view={view} common={common} />
        </Pane>
      ),
    },
  ];
  return (
    <section
      className={styles['panel']}
      aria-labelledby="details-title"
      data-testid="details-panel"
    >
      <h2 id="details-title" className={styles['title']}>
        Detalhes
      </h2>
      <Tabs
        label="Detalhes da telemetria"
        items={items}
        value={tab}
        onChange={(id) => {
          if (isDetailTab(id)) onTabChange(id);
        }}
      />
    </section>
  );
}
