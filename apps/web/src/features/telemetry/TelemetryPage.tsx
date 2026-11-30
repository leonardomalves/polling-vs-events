/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        TelemetryPage.tsx
 * @description Telemetry page (reads the session collection, so the history survives route changes) in reading order: header with health and controls, attention strip, seven KPIs, event flow, four charts on one time axis and a tabbed details panel, all in one screen.
 *
 * Copyright (c) 2026 Leonardo Lima
 */
import { Pause, Play } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { windowPoints } from '../../domain/telemetry';
import { isFresh, summarizeHealth } from '../../domain/thresholds';
import { useReportApiStatus } from '../../lib/apiStatus';
import { useTelemetrySession } from '../../lib/session';
import { formatSeconds } from '../../domain/format';
import { useNow } from '../../lib/useDomHelpers';
import { Badge, Button, KpiStrip, PageHeader } from '../../ui';
import { DemoLoadControl } from '../demo-load/DemoLoadControl';
import { AttentionStrip, HealthPill } from './HealthPill';
import { DetailsPanel } from './DetailsPanel';
import { FlowStrip } from './FlowStrip';
import { TelemetryKpi } from './TelemetryKpi';
import styles from './TelemetryPage.module.css';
import {
  ApiRequestsChart,
  CostChart,
  DatabaseLoadChart,
  LatencyChart,
  type ChartContext,
} from './TelemetryCharts';
import { RANGES, TimeRangeControl } from './TimeRangeControl';
import {
  KPI_ORDER,
  buildFlow,
  buildKpiViews,
  collectionApiStatus,
  describeFreshness,
  restartNotice,
} from './telemetryView';

export function TelemetryPage(): ReactNode {
  // the collection, the window, the axis, the pause and the open tab belong to the session: they are
  // still there when the user comes back from another route
  const { feed, intervalMs, prefs, setRange, setAxis, setDetailTab } = useTelemetrySession();
  const { range, axis } = prefs;
  const now = useNow(500);

  const selected = RANGES.find((r) => r.id === range);
  const rangeMs = selected?.ms ?? 300_000;
  const points = feed.points;
  const view = useMemo(() => windowPoints(points, rangeMs), [points, rangeMs]);
  const times = useMemo(() => view.map((p) => p.t), [view]);

  const clock = feed.paused && feed.lastCollectedAt !== null ? feed.lastCollectedAt : now;
  const ageMs = feed.lastCollectedAt === null ? null : Math.max(0, clock - feed.lastCollectedAt);
  const health = summarizeHealth({ points, collection: feed.state, ageMs, intervalMs });
  // past three intervals the readings are old: they stay on screen, dimmed, and never read as current
  const stale = points.length > 0 && !feed.paused && !isFresh(ageMs, intervalMs);
  const kpis = useMemo(() => buildKpiViews({ points, view, stale }), [points, view, stale]);
  const flow = useMemo(() => buildFlow(points), [points]);
  const notice = useMemo(() => restartNotice(points), [points]);
  const freshness = describeFreshness({
    state: feed.state,
    paused: feed.paused,
    ageMs,
    error: feed.error,
  });
  const apiStatus = collectionApiStatus(feed.state, feed.paused);
  useReportApiStatus(apiStatus.level, apiStatus.label);

  const common: ChartContext = { times, gapMs: intervalMs * 3, rangeMs, timeAxis: axis };

  return (
    <div className={styles['page']} data-testid="telemetry-page" data-points={points.length}>
      <PageHeader
        title="Telemetria da API"
        actions={
          <div className={styles['controls']}>
            <Badge mono data-testid="telemetry-interval">
              GET /metrics · coleta a cada {formatSeconds(intervalMs / 1000).text}
            </Badge>
            <HealthPill summary={health} />
            <TimeRangeControl
              value={range}
              onChange={setRange}
              axis={axis}
              onAxisChange={setAxis}
            />
            <Button
              icon={feed.paused ? Play : Pause}
              pressed={feed.paused}
              onClick={feed.paused ? feed.resume : feed.pause}
              data-testid="telemetry-pause"
            >
              {feed.paused ? 'Retomar' : 'Pausar'}
              <span className="sr-only"> coleta</span>
            </Button>
            <p
              className={styles['freshness']}
              data-healthy={freshness.healthy ? 'true' : 'false'}
              data-testid="telemetry-freshness"
            >
              {freshness.text}
            </p>
          </div>
        }
      />
      <div className={styles['band']}>
        <AttentionStrip
          summary={health}
          paused={feed.paused}
          notices={notice === null ? [] : [notice]}
        />
        <DemoLoadControl />
      </div>
      <KpiStrip label="Indicadores da API" count={7} testId="telemetry-kpis">
        {KPI_ORDER.map((id) => (
          <TelemetryKpi key={id} view={kpis[id]} />
        ))}
      </KpiStrip>
      <FlowStrip steps={flow} stale={stale} />
      <div className={styles['main']}>
        <div className={styles['charts']}>
          <DatabaseLoadChart view={view} common={common} />
          <ApiRequestsChart view={view} common={common} />
          <LatencyChart view={view} common={common} />
          <CostChart view={view} common={common} />
        </div>
        <div className={styles['details']}>
          <DetailsPanel
            points={points}
            view={view}
            common={common}
            rangeLabel={selected?.label ?? ''}
            tab={prefs.detailTab}
            onTabChange={setDetailTab}
            stale={stale}
          />
        </div>
      </div>
    </div>
  );
}
