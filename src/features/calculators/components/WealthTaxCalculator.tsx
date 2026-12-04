"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeWealthTax } from "@sextante/core/calculators/impuesto-patrimonio";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function WealthTaxCalculator() {
  const t = useTranslations("calc.impuesto-patrimonio");
  const { formatEUR, formatPercent } = useFormat();
  const totalWealth = useBoundNumberField("totalWealth", 1500000);
  const primaryResidenceValue = useBoundNumberField("primaryResidenceValue", 300000);
  const exemptMinimum = useBoundNumberField("exemptMinimum", 700000);
  const regionalRebate = useBoundNumberField("regionalRebate", 0);

  const inputs = useInputs({ totalWealth, primaryResidenceValue, exemptMinimum, regionalRebate });
  const result = useMemo(() => computeWealthTax(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="sidebar"
      notice={<Notice>{t("note", { year: FISCAL_YEAR_LABEL })}</Notice>}
      inputs={
        <>
          <NumField field={totalWealth} step={50000} />
          <NumField field={primaryResidenceValue} step={25000} />
          <NumField field={exemptMinimum} step={50000} />
          <NumField field={regionalRebate} min={0} max={100} step={5} />
        </>
      }
      results={
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label={t("tax")} value={formatEUR(result.tax)} highlight />
          <Stat label={t("taxableBase")} value={formatEUR(result.taxableBase)} />
          <Stat label={t("grossTax")} value={formatEUR(result.grossTax)} />
          <Stat label={t("effectiveRate")} value={formatPercent(result.effectiveRate)} />
        </div>
      }
    />
  );
}
