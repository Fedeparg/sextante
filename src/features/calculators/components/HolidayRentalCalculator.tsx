"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeHolidayRental } from "@sextante/core/calculators/rentabilidad-alquiler-vacacional";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function HolidayRentalCalculator() {
  const t = useTranslations("calc.rentabilidad-alquiler-vacacional");
  const { formatEUR, formatPercent } = useFormat();
  const purchasePrice = useBoundNumberField("purchasePrice", 200000);
  const purchaseCosts = useBoundNumberField("purchaseCosts", 20000);
  const nightlyRate = useBoundNumberField("nightlyRate", 100);
  const occupiedNights = useBoundNumberField("occupiedNights", 200);
  const managementRate = useBoundNumberField("managementRate", 20);
  const cleaningFee = useBoundNumberField("cleaningFee", 50);
  const avgStayNights = useBoundNumberField("avgStayNights", 4);
  const annualExpenses = useBoundNumberField("annualExpenses", 4000);

  const inputs = useInputs({
    purchasePrice,
    purchaseCosts,
    nightlyRate,
    occupiedNights,
    managementRate,
    cleaningFee,
    avgStayNights,
    annualExpenses,
  });
  const result = useMemo(() => computeHolidayRental(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={purchasePrice} step={5000} />
          <NumField field={purchaseCosts} step={1000} />
          <NumField field={nightlyRate} step={5} />
          <NumField field={occupiedNights} min={0} max={365} step={5} />
          <NumField field={managementRate} min={0} max={100} step={1} />
          <NumField field={cleaningFee} step={5} />
          <NumField field={avgStayNights} min={1} step={1} />
          <NumField field={annualExpenses} step={250} />
        </>
      }
      results={
        <StatGrid columns={3}>
          <Stat label={t("netYield")} value={formatPercent(result.netYield)} highlight />
          <Stat label={t("grossYield")} value={formatPercent(result.grossYield)} />
          <Stat label={t("grossIncome")} value={formatEUR(result.grossIncome)} />
          <Stat label={t("netIncome")} value={formatEUR(result.netIncome)} />
          <Stat label={t("occupancyRate")} value={formatPercent(result.occupancyRate)} />
          <Stat label={t("managementCost")} value={formatEUR(result.managementCost)} />
          <Stat label={t("cleaningCost")} value={formatEUR(result.cleaningCost)} />
        </StatGrid>
      }
    />
  );
}
