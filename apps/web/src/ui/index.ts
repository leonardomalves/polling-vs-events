/**
 * @author      Leonardo Lima (KREV)
 * @email       leonardomalvesg@gmail.com
 * @github      https://github.com/leonardomalves
 *
 * @project     polling-vs-events
 * @file        index.ts
 * @description Public surface of the UI layer: primitives and patterns (no dependency on data layers).
 *
 * Copyright (c) 2026 Leonardo Lima
 */
export { Badge, type BadgeProps } from './Badge';
export { Button, type ButtonProps } from './Button';
export { Chip, type ChipProps } from './Chip';
export { cx } from './cx';
export { Icon, type IconProps } from './Icon';
export { SegmentedControl, type SegmentOption } from './SegmentedControl';
export { StatusIcon } from './StatusIcon';
export { Tabs, type TabItem, type TabsProps } from './Tabs';
export { ThemeToggle } from './ThemeToggle';
export { useElementSize, type ElementSize } from './hooks/useElementSize';
export {
  ActivityIndicator,
  type ActivityDetail,
  type ActivityIndicatorProps,
} from './patterns/ActivityIndicator';
export { AppShell, type AppShellProps } from './patterns/AppShell';
export {
  ChartCard,
  MAX_TABLE_ROWS,
  type ChartCardProps,
  type LegendItem,
  type TableData,
} from './patterns/ChartCard';
export { DataTable, type DataColumn, type DataTableProps } from './patterns/DataTable';
export { FoldCell, FoldGrid } from './patterns/FoldGrid';
export { KpiCard, type KpiCardProps, type KpiTrend, type KpiVariant } from './patterns/KpiCard';
export { KpiStrip } from './patterns/KpiStrip';
export { MetricList, MetricRow } from './patterns/MetricRow';
export { PageHeader, type PageHeaderProps } from './patterns/PageHeader';
export { setTheme, syncStoredTheme, useTheme, THEME_STORAGE_KEY, type Theme } from './theme';
export type { DataAttributes, Entity, IconComponent, Level } from './types';
