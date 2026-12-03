"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeBudget } from "@sextante/core/calculators/presupuesto";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import BreakdownDonut from "@/shared/charts/BreakdownDonut";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function BudgetCalculator() {
  const t = useTranslations("calc.presupuesto-mensual");
  const { formatEUR, formatPercent } = useFormat();
  const income = useBoundNumberField("income", 2000);
  const needs = useBoundNumberField("needs", 1000);
  const wants = useBoundNumberField("wants", 600);

  const inputs = useInputs({ income, needs, wants });
  const result = useMemo(() => computeBudget(inputs), [inputs]);

  const rows = [
    { key: "needs", actual: result.needsRate, target: 50, recommended: result.recommendedNeeds },
    { key: "wants", actual: result.wantsRate, target: 30, recommended: result.recommendedWants },
    { key: "savings", actual: result.savingsRate, target: 20, recommended: result.recommendedSavings },
  ] as const;

  return (
    <CalculatorLayout
      layout="sidebar"
      inputs={
        <>
          <NumField field={income} step={100} />
          <NumField field={needs} step={50} />
          <NumField field={wants} step={50} />
        </>
      }
      results={
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label={t("savings")} value={formatEUR(result.savings)} highlight />
            <Stat label={t("savingsRate")} value={formatPercent(result.savingsRate)} />
            <Stat label={t("annualSavings")} value={formatEUR(result.annualSavings)} />
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <h2 className="mb-3 text-sm font-medium text-foreground">{t("comparisonTitle")}</h2>
            <div className="grid gap-2 text-sm">
              <div className="grid grid-cols-3 text-xs font-semibold uppercase tracking-wide text-muted">
                <span>{t("comparisonCategory")}</span>
                <span className="text-right">{t("comparisonActual")}</span>
                <span className="text-right">{t("comparisonTarget")}</span>
              </div>
              {rows.map((r) => (
                <div key={r.key} className="grid grid-cols-3 items-center border-t border-border pt-2">
                  <span className="text-foreground">
                    {t(`slice${r.key === "needs" ? "Needs" : r.key === "wants" ? "Wants" : "Savings"}`)}
                  </span>
                  <span className="text-right font-medium text-foreground">{formatPercent(r.actual)}</span>
                  <span className="text-right text-muted">
                    {formatPercent(r.target)} · {formatEUR(r.recommended)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <BreakdownDonut
            title={t("donutTitle")}
            centerLabel={t("donutCenter")}
            data={[
              { name: t("sliceNeeds"), value: inputs.needs, color: "var(--brand)" },
              { name: t("sliceWants"), value: inputs.wants, color: "var(--accent)" },
              { name: t("sliceSavings"), value: Math.max(0, result.savings), color: "var(--muted)" },
            ]}
          />
        </>
      }
    />
  );
}
