/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TelemetryKpi.tsx
 * @description Maps a telemetry KPI view-model onto the generic KPI card: icon capsule, sparkline for the rate KPIs and the meter for the connections.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Activity, Cpu, Database, GitFork, OctagonAlert, Users, Zap } from 'lucide-react';
import { Gauge } from '../../charts/Gauge';
import { Sparkline } from '../../charts/Sparkline';
import { formatTrend } from '../../domain/format';
import { KpiCard, type IconComponent } from '../../ui';
import type { KpiIconKey, KpiView } from './telemetryView';

const ICONS: Record<KpiIconKey, IconComponent> = {
  database: Database,
  traffic: Activity,
  lag: Zap,
  error: OctagonAlert,
  clients: Users,
  fanout: GitFork,
  cpu: Cpu,
};

export interface TelemetryKpiProps {
  view: KpiView;
}

/** One cell of the telemetry strip: the view-model drawn by the generic KPI card. */
export function TelemetryKpi({ view }: TelemetryKpiProps) {
  const { meter, spark } = view;
  return (
    <KpiCard
      id={view.id}
      label={view.label}
      value={view.value}
      unit={view.unit}
      noData={view.noData}
      stale={view.stale}
      level={view.level}
      variant="cell"
      icon={ICONS[view.icon]}
      {...(view.waiting === undefined ? {} : { waitingText: view.waiting })}
      {...(view.entity === null ? {} : { entity: view.entity })}
      {...(view.context === undefined ? {} : { context: view.context })}
      {...(view.help === undefined ? {} : { help: view.help })}
      trend={
        view.trend === null
          ? null
          : {
              direction: view.trend.direction,
              text: formatTrend(view.trend.direction, view.trend.changePct),
            }
      }
      {...(spark === null ? {} : { spark: <Sparkline values={spark} slot={view.sparkSlot} /> })}
      {...(meter === null
        ? {}
        : {
            meter: (
              <Gauge
                percent={meter.percent}
                level={view.level}
                limit={meter.limit}
                label={meter.label}
                valueText={meter.valueText}
                testId={meter.testId}
              />
            ),
          })}
    />
  );
}
