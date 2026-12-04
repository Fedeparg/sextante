"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeFundCost } from "@sextante/core/calculators/comisiones-fondos";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import StatGrid from "@/shared/ui/StatGrid";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function FundCostCalculator() {
  const t = useTranslations("calc.comisiones-fondos");
  const { formatEUR, formatPercent } = useFormat();

  const initial = useBoundNumberField("initial", 10000);
  const monthlyContribution = useBoundNumberField("monthlyContribution", 200);
  const grossReturn = useBoundNumberField("grossReturn", 6);
  const years = useBoundNumberField("years", 25);
  // Defaults frame the usual Spanish comparison: a bank fund around 1.8 % against an index fund at 0.2 %.
  const highTer = useBoundNumberField("highTer", 1.8);
  const lowTer = useBoundNumberField("lowTer", 0.2);
  const custodyFee = useBoundNumberField("custodyFee", 0);

  const inputs = useInputs({ initial, monthlyContribution, grossReturn, years, highTer, lowTer, custodyFee });
  const result = useMemo(() => computeFundCost(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={initial} step={1000} min={0} />
          <NumField field={monthlyContribution} step={50} min={0} />
          <NumField field={grossReturn} step={0.5} max={100} />
          <NumField field={years} step={1} min={0} max={70} />
          <NumField field={highTer} step={0.1} min={0} max={100} />
          <NumField field={lowTer} step={0.05} min={0} max={100} />
          <NumField field={custodyFee} step={0.05} min={0} max={100} />
        </>
      }
      results={
        <>
          <p className="rounded-xl border border-border bg-surface p-4 text-sm text-foreground">
            {t("summary", {
              amount: formatEUR(Math.abs(result.feeCost)),
              // A "high-fee" fund that is really the cheaper one leaves you better off, not "−X less".
              direction: result.feeCost < 0 ? "more" : "less",
              years: result.series.length - 1,
            })}
          </p>
          <StatGrid>
            <Stat label={t("feeCost")} value={formatEUR(result.feeCost)} highlight />
            <Stat label={t("feeCostShare")} value={formatPercent(result.feeCostShare)} />
            <Stat label={t("lowCostFinal")} value={formatEUR(result.lowCostFinal)} />
            <Stat label={t("highCostFinal")} value={formatEUR(result.highCostFinal)} />
            <Stat label={t("totalContributed")} value={formatEUR(result.totalContributed)} />
            <Stat label={t("highCostFees")} value={formatEUR(result.highCostFees)} />
            <Stat label={t("lowCostFees")} value={formatEUR(result.lowCostFees)} />
          </StatGrid>

          {result.series.length > 1 && (
            <TimeSeriesChart
              title={t("chartTitle")}
              data={result.series}
              xKey="year"
              stack={[]}
              lines={[
                { key: "lowCost", name: t("seriesLow"), color: "var(--brand)", dashed: false },
                { key: "highCost", name: t("seriesHigh"), color: "var(--accent)", dashed: false },
                { key: "contributed", name: t("seriesContributed"), color: "var(--muted)" },
              ]}
              valueKey="lowCost"
            />
          )}
        </>
      }
    />
  );
}
