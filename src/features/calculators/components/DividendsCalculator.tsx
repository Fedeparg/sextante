"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { SPAIN_SAVINGS_WITHHOLDING_PCT } from "@sextante/core/fiscal/countries";
import { computeDividends } from "@sextante/core/calculators/dividendos";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function DividendsCalculator() {
  const t = useTranslations("calc.dividendos");
  const { formatEUR, formatPercent } = useFormat();

  const shares = useBoundNumberField("shares", 100);
  const dividendPerShare = useBoundNumberField("dividendPerShare", 1.5);
  const sharePrice = useBoundNumberField("sharePrice", 50);
  const withholdingRate = useBoundNumberField("withholdingRate", SPAIN_SAVINGS_WITHHOLDING_PCT);
  const annualGrowth = useBoundNumberField("annualGrowth", 5);
  const years = useBoundNumberField("years", 10);

  const inputs = useInputs({ shares, dividendPerShare, sharePrice, withholdingRate, annualGrowth, years });
  const result = useMemo(() => computeDividends(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice>{t("note")}</Notice>}
      inputs={
        <>
          <NumField field={shares} step={10} />
          <NumField field={dividendPerShare} step={0.1} />
          <NumField field={sharePrice} step={1} />
          <NumField field={withholdingRate} step={1} max={100} />
          <NumField field={annualGrowth} step={0.5} max={100} />
          <NumField field={years} step={1} max={70} />
        </>
      }
      results={
        <>
          <StatGrid columns={3}>
            <Stat label={t("net")} value={formatEUR(result.net)} highlight />
            <Stat label={t("gross")} value={formatEUR(result.gross)} />
            <Stat label={t("withheld")} value={formatEUR(result.withheld)} />
            <Stat label={t("netYield")} value={result.netYield === null ? "—" : formatPercent(result.netYield)} />
            {inputs.years > 0 && <Stat label={t("cumulativeNet")} value={formatEUR(result.cumulativeNet)} />}
            {inputs.years > 0 && <Stat label={t("finalYearNet")} value={formatEUR(result.finalYearNet)} />}
          </StatGrid>

          {inputs.years > 0 && (
            <TimeSeriesChart
              title={t("chartTitle")}
              data={result.series}
              xKey="year"
              stack={[{ key: "cumulativeNet", name: t("seriesCumulativeNet"), color: "var(--accent)" }]}
              valueKey="cumulativeNet"
            />
          )}
        </>
      }
    />
  );
}
