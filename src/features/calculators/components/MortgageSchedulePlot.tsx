"use client";

import { useTranslations } from "next-intl";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MortgageYearPoint } from "@sextante/core/calculators/hipoteca";
import { useFormat } from "@/shared/format/use-format";
import ChartTooltip from "@/shared/charts/ChartTooltip";

/**
 * The Recharts part of the mortgage schedule chart, split out so `next/dynamic` loads Recharts
 * after hydration (see `TimeSeriesPlot` for why that changes nothing visible).
 */
export default function MortgageSchedulePlot({ schedule }: { schedule: readonly MortgageYearPoint[] }) {
  const t = useTranslations("calc.hipoteca-fija");
  const tc = useTranslations("chart");
  const { formatCompactEUR } = useFormat();

  return (
    <ResponsiveContainer>
      <ComposedChart data={schedule} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="year" tick={{ fontSize: 12, fill: "var(--muted)" }} />
        <YAxis tick={{ fontSize: 12, fill: "var(--muted)" }} tickFormatter={formatCompactEUR} width={70} />
        <Tooltip content={<ChartTooltip labelPrefix={tc("axisYear")} />} />
        <Legend />
        <Bar dataKey="principalPaid" name={t("seriesPrincipal")} stackId="cuota" fill="var(--brand)" />
        <Bar dataKey="interestPaid" name={t("seriesInterest")} stackId="cuota" fill="var(--accent)" />
        <Line
          type="monotone"
          dataKey="balance"
          name={t("seriesBalance")}
          stroke="var(--muted)"
          strokeWidth={2}
          dot={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
