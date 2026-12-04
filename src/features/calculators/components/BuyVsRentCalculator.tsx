"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeBuyVsRent } from "@sextante/core/calculators/hipoteca-vs-alquiler";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function BuyVsRentCalculator() {
  const t = useTranslations("calc.hipoteca-vs-alquiler");
  const { formatEUR } = useFormat();
  const purchasePrice = useBoundNumberField("purchasePrice", 250000);
  const purchaseCosts = useBoundNumberField("purchaseCosts", 25000);
  const downPayment = useBoundNumberField("downPayment", 50000);
  const mortgageRate = useBoundNumberField("mortgageRate", 3);
  const mortgageTerm = useBoundNumberField("mortgageTerm", 30);
  const annualCostRate = useBoundNumberField("annualCostRate", 1);
  const appreciationRate = useBoundNumberField("appreciationRate", 2);
  const monthlyRent = useBoundNumberField("monthlyRent", 1000);
  const rentGrowthRate = useBoundNumberField("rentGrowthRate", 2);
  const investmentReturn = useBoundNumberField("investmentReturn", 5);
  const horizonYears = useBoundNumberField("horizonYears", 10);
  const sellingCostsRate = useBoundNumberField("sellingCostsRate", 5);

  const inputs = useInputs({
    purchasePrice,
    purchaseCosts,
    downPayment,
    mortgageRate,
    mortgageTerm,
    annualCostRate,
    appreciationRate,
    monthlyRent,
    rentGrowthRate,
    investmentReturn,
    horizonYears,
    sellingCostsRate,
  });
  const result = useMemo(() => computeBuyVsRent(inputs), [inputs]);

  const verdict =
    result.cheaper === "tie"
      ? t("verdictTie")
      : t("verdict", {
          option: result.cheaper === "buy" ? t("optionBuy") : t("optionRent"),
          amount: formatEUR(Math.abs(result.difference)),
          years: inputs.horizonYears,
        });

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice variant="info">{t("note")}</Notice>}
      summary={verdict}
      inputs={
        <>
          <NumField field={purchasePrice} step={5000} />
          <NumField field={purchaseCosts} step={1000} />
          <NumField field={downPayment} step={5000} />
          <NumField field={mortgageRate} step={0.1} max={100} />
          <NumField field={mortgageTerm} min={1} step={1} />
          <NumField field={annualCostRate} step={0.1} max={100} />
          <NumField field={appreciationRate} step={0.5} min={-100} />
          <NumField field={monthlyRent} step={50} />
          <NumField field={rentGrowthRate} step={0.5} min={-100} />
          <NumField field={investmentReturn} step={0.5} min={-100} />
          <NumField field={horizonYears} min={1} step={1} />
          <NumField field={sellingCostsRate} step={0.5} max={100} />
        </>
      }
      results={
        <>
          <div className="rounded-xl border border-brand bg-brand-soft p-4 text-brand">
            <div className="text-sm font-medium opacity-80">{t("verdictTitle")}</div>
            <p className="mt-1 text-lg font-semibold">{verdict}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("buyNetCost")} value={formatEUR(result.buyNetCost)} />
            <Stat label={t("rentNetCost")} value={formatEUR(result.rentNetCost)} />
            <Stat label={t("buyEquityEnd")} value={formatEUR(result.buyEquityEnd)} />
            <Stat label={t("totalRentPaid")} value={formatEUR(result.totalRentPaid)} />
          </div>
        </>
      }
    />
  );
}
