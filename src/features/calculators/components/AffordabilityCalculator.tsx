"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeAffordability } from "@sextante/core/calculators/hipoteca-asequible";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function AffordabilityCalculator() {
  const t = useTranslations("calc.que-hipoteca-me-puedo-permitir");
  const { formatEUR, formatEURCents } = useFormat();
  const netMonthlyIncome = useBoundNumberField("netMonthlyIncome", 2000);
  const monthlyDebts = useBoundNumberField("monthlyDebts", 0);
  const downPayment = useBoundNumberField("downPayment", 40000);
  const annualRate = useBoundNumberField("annualRate", 3);
  const termYears = useBoundNumberField("termYears", 30);
  const effortRatio = useBoundNumberField("effortRatio", 35);
  const maxLtv = useBoundNumberField("maxLtv", 80);
  const purchaseCostsRate = useBoundNumberField("purchaseCostsRate", 12);

  const inputs = useInputs({
    netMonthlyIncome,
    monthlyDebts,
    downPayment,
    annualRate,
    termYears,
    effortRatio,
    maxLtv,
    purchaseCostsRate,
  });
  const result = useMemo(() => computeAffordability(inputs), [inputs]);

  const bindingText = result.binding === "income" ? t("bindingIncome") : t("bindingSavings");

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={netMonthlyIncome} step={100} />
          <NumField field={monthlyDebts} step={50} />
          <NumField field={downPayment} step={5000} />
          <NumField field={annualRate} step={0.1} max={100} />
          <NumField field={termYears} step={1} min={1} max={40} />
          <NumField field={effortRatio} step={1} max={100} />
          <NumField field={maxLtv} step={5} max={100} />
          <NumField field={purchaseCostsRate} step={1} max={100} />
        </>
      }
      results={
        <>
          <StatGrid columns={3}>
            <Stat label={t("maxPrice")} value={formatEUR(result.maxPrice)} highlight />
            <Stat label={t("maxLoan")} value={formatEUR(result.maxLoan)} />
            <Stat label={t("estimatedMonthlyPayment")} value={formatEURCents(result.estimatedMonthlyPayment)} />
            <Stat label={t("downPaymentNeeded")} value={formatEUR(result.downPaymentNeeded)} />
            <Stat label={t("purchaseCostsAmount")} value={formatEUR(result.purchaseCostsAmount)} />
            <Stat label={t("maxMonthlyPayment")} value={formatEURCents(result.maxMonthlyPayment)} />
          </StatGrid>
          <p className="text-sm text-muted">
            {t("bindingLabel")} <span className="font-medium text-foreground">{bindingText}</span>
          </p>
        </>
      }
    />
  );
}
