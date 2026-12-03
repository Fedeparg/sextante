"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeRentalYield } from "@sextante/core/calculators/rentabilidad-alquiler";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function RentalYieldCalculator() {
  const t = useTranslations("calc.rentabilidad-alquiler");
  const { formatEUR, formatPercent } = useFormat();
  const purchasePrice = useBoundNumberField("purchasePrice", 200000);
  const purchaseCosts = useBoundNumberField("purchaseCosts", 20000);
  const monthlyRent = useBoundNumberField("monthlyRent", 1000);
  const vacancyRate = useBoundNumberField("vacancyRate", 5);
  const ibiAnnual = useBoundNumberField("ibiAnnual", 400);
  const communityMonthly = useBoundNumberField("communityMonthly", 50);
  const insuranceAnnual = useBoundNumberField("insuranceAnnual", 200);
  const maintenanceAnnual = useBoundNumberField("maintenanceAnnual", 500);

  const inputs = useInputs({
    purchasePrice,
    purchaseCosts,
    monthlyRent,
    vacancyRate,
    ibiAnnual,
    communityMonthly,
    insuranceAnnual,
    maintenanceAnnual,
  });
  const result = useMemo(() => computeRentalYield(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={purchasePrice} step={5000} />
          <NumField field={purchaseCosts} step={1000} />
          <NumField field={monthlyRent} step={50} />
          <NumField field={vacancyRate} step={1} max={100} />
          <NumField field={ibiAnnual} step={50} />
          <NumField field={communityMonthly} step={10} />
          <NumField field={insuranceAnnual} step={50} />
          <NumField field={maintenanceAnnual} step={100} />
        </>
      }
      results={
        <StatGrid columns={3}>
          <Stat label={t("netYield")} value={formatPercent(result.netYield)} highlight />
          <Stat label={t("grossYield")} value={formatPercent(result.grossYield)} />
          <Stat label={t("monthlyNetCashflow")} value={formatEUR(result.monthlyNetCashflow)} />
          <Stat label={t("effectiveRentIncome")} value={formatEUR(result.effectiveRentIncome)} />
          <Stat label={t("totalAnnualExpenses")} value={formatEUR(result.totalAnnualExpenses)} />
          <Stat label={t("netIncome")} value={formatEUR(result.netIncome)} />
        </StatGrid>
      }
    />
  );
}
