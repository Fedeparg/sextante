"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeRetirement } from "@sextante/core/calculators/ahorro-jubilacion";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import BreakdownDonut from "@/shared/charts/BreakdownDonut";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function RetirementCalculator() {
  const t = useTranslations("calc.ahorro-jubilacion");
  const { formatEUR, formatEURCents, formatNumber } = useFormat();

  const currentAge = useBoundNumberField("currentAge", 30);
  const retirementAge = useBoundNumberField("retirementAge", 67);
  const currentSavings = useBoundNumberField("currentSavings", 15000);
  const monthlySavings = useBoundNumberField("monthlySavings", 300);
  const annualReturn = useBoundNumberField("annualReturn", 6);
  const inflationRate = useBoundNumberField("inflationRate", 2.5);
  const annualFee = useBoundNumberField("annualFee", 0.3);
  const contributionGrowth = useBoundNumberField("contributionGrowth", 0);

  const inputs = useInputs({
    currentAge,
    retirementAge,
    currentSavings,
    monthlySavings,
    annualReturn,
    inflationRate,
    annualFee,
    contributionGrowth,
  });
  const result = useMemo(() => computeRetirement(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice>{t("note")}</Notice>}
      inputs={
        <>
          <NumField field={currentAge} step={1} max={100} />
          <NumField field={retirementAge} step={1} max={100} />
          <NumField field={currentSavings} step={1000} />
          <NumField field={monthlySavings} step={50} />
          <NumField field={annualReturn} step={0.5} min={-100} max={100} />
          <NumField field={inflationRate} step={0.1} min={0} max={100} />
          <NumField field={annualFee} step={0.1} min={0} max={100} />
          <NumField field={contributionGrowth} step={0.5} min={0} max={100} />
        </>
      }
      results={
        <>
          <StatGrid>
            <Stat label={t("finalRealValue")} value={formatEUR(result.finalRealValue)} highlight />
            <Stat label={t("finalValue")} value={formatEUR(result.finalValue)} />
            <Stat label={t("monthlyIncome")} value={formatEURCents(result.monthlyIncome)} />
            <Stat label={t("monthlyIncomeNominal")} value={formatEURCents(result.monthlyIncomeNominal)} />
            <Stat label={t("yearsToRetirement")} value={formatNumber(result.yearsToRetirement)} />
          </StatGrid>

          <TimeSeriesChart
            title={t("chartTitle")}
            data={result.series}
            xKey="year"
            stack={[
              { key: "contributed", name: t("seriesContributed"), color: "var(--brand)" },
              { key: "interest", name: t("seriesInterest"), color: "var(--accent)" },
            ]}
            lines={[{ key: "realValue", name: t("seriesReal"), color: "var(--muted)" }]}
            valueKey="value"
            contributedKey="contributed"
            interestKey="interest"
          />

          <BreakdownDonut
            title={t("donutTitle")}
            centerLabel={t("donutCenter")}
            data={[
              { name: t("seriesContributed"), value: result.totalContributed, color: "var(--brand)" },
              { name: t("seriesInterest"), value: result.totalInterest, color: "var(--accent)" },
            ]}
          />
        </>
      }
    />
  );
}
