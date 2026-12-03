"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartTooltip from "./ChartTooltip";
import type { ShadedRange } from "./TimeSeriesChart";
import type { RangeSelection, useRangeSelection } from "./use-range-selection";

/**
 * Row type used to instantiate the Recharts components that take a key as text. Their
 * `TypedDataKey<T>` is a conditional type TypeScript cannot resolve while `T` is generic; the keys
 * are already checked against the row type in `TimeSeriesChart`'s props.
 */
type RechartsRow = Record<string, unknown>;

/** `SeriesDef` / `BandDef` with the keys widened to text (already checked by the wrapper). */
type PlotSeries = { key: string; name: string; color: string; dashed?: boolean };
type PlotBand = { lowKey: string; highKey: string; name: string; color: string };

export type TimeSeriesPlotProps = {
  data: readonly object[];
  xKey: string;
  stack: readonly PlotSeries[];
  lines: readonly PlotSeries[];
  bands: readonly PlotBand[];
  showYAxis: boolean;
  xFormat?: (value: string | number) => string;
  formatAxisValue: (n: number) => string;
  yDomain: "zero" | "fit";
  fittedYDomain?: [number, number];
  xMinTickGap: number;
  xInterval: "preserveEnd" | "preserveStartEnd";
  showLegend: boolean;
  tooltipLabelPrefix: string;
  totalKeys: string[];
  totalLabel?: string;
  currency?: string;
  shadedRanges: readonly ShadedRange[];
  selection: RangeSelection | null;
  selectionHandlers: ReturnType<typeof useRangeSelection>["handlers"];
};

const toNum = (v: unknown) => (v === undefined ? 0 : Number(v));

/**
 * The Recharts part of `TimeSeriesChart`, in its own module so `next/dynamic` can load it (and
 * Recharts with it, ~120 KB gzipped) after hydration instead of on the critical path. Why that
 * is free: `ResponsiveContainer` measures its parent in the browser, so on the server it rendered
 * nothing anyway. Everything around it (title, selection summary, accessible table) stays in the
 * wrapper and is still server-rendered; the wrapper also owns the fixed-height box this fills, so
 * the late arrival causes no layout shift.
 */
export default function TimeSeriesPlot({
  data,
  xKey,
  stack,
  lines,
  bands,
  showYAxis,
  xFormat,
  formatAxisValue,
  yDomain,
  fittedYDomain,
  xMinTickGap,
  xInterval,
  showLegend,
  tooltipLabelPrefix,
  totalKeys,
  totalLabel,
  currency,
  shadedRanges,
  selection,
  selectionHandlers,
}: TimeSeriesPlotProps) {
  return (
    <ResponsiveContainer>
      <AreaChart
        data={data}
        margin={{ top: 8, right: showYAxis ? 8 : 2, bottom: 0, left: showYAxis ? 8 : 2 }}
        {...selectionHandlers}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis<RechartsRow>
          dataKey={xKey}
          // Compact mode has no X axis either: the caller shows the date range above, so
          // the chart takes the full width without clipped labels.
          hide={!showYAxis}
          tick={{ fontSize: 12, fill: "var(--muted)" }}
          // Without `xFormat` no formatter is passed: the axis renders as before.
          tickFormatter={xFormat}
          // With hundreds of points (a daily series) Recharts would draw one label per
          // point: `xMinTickGap` spaces them and `preserveStartEnd` guarantees the ends.
          minTickGap={xMinTickGap}
          interval={xInterval}
        />
        <YAxis
          hide={!showYAxis}
          tick={{ fontSize: 12, fill: "var(--muted)" }}
          tickFormatter={formatAxisValue}
          width={70}
          domain={fittedYDomain ?? [0, "auto"]}
          // Without this Recharts extends the domain to include the baseline (0) it uses
          // internally to fill the stacked area, and the 1% fit has no visible effect.
          allowDataOverflow={yDomain === "fit"}
        />
        <Tooltip
          content={
            <ChartTooltip
              labelPrefix={tooltipLabelPrefix}
              totalKeys={totalKeys}
              totalLabel={totalLabel}
              currency={currency}
              labelFormat={xFormat}
            />
          }
        />
        {showLegend && <Legend />}
        {stack.map((s) => (
          <Area<RechartsRow>
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stackId="stack"
            stroke={s.color}
            fill={s.color}
            fillOpacity={0.25}
            strokeWidth={2}
          />
        ))}
        {bands.map((b) => (
          <Area
            key={`${b.lowKey}-${b.highKey}`}
            type="monotone"
            // Recharts draws a range area when `dataKey` returns [min, max].
            dataKey={(row: RechartsRow) => [toNum(row[b.lowKey]), toNum(row[b.highKey])]}
            name={b.name}
            stroke="none"
            fill={b.color}
            fillOpacity={0.18}
            activeDot={false}
            isAnimationActive={false}
          />
        ))}
        {lines.map((l) => (
          <Line
            key={l.key}
            type="monotone"
            dataKey={l.key}
            name={l.name}
            stroke={l.color}
            strokeWidth={l.dashed === false ? 2 : 1.5}
            strokeDasharray={l.dashed === false ? undefined : "5 5"}
            dot={false}
          />
        ))}
        {shadedRanges.map((range, index) => (
          <ReferenceArea
            key={`shaded-${index}`}
            x1={range.from}
            x2={range.to}
            label={range.label}
            strokeOpacity={0}
            fill="var(--warning)"
            fillOpacity={0.1}
          />
        ))}
        {selection && (
          <ReferenceArea
            x1={Math.min(selection.start, selection.end)}
            x2={Math.max(selection.start, selection.end)}
            strokeOpacity={0}
            fill="var(--brand)"
            fillOpacity={0.12}
          />
        )}
      </AreaChart>
    </ResponsiveContainer>
  );
}
