"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  EMPLOYMENT_TYPES,
  INCOME_STABILITY,
  computeEmergencyFund,
  type EmploymentType,
  type IncomeStability,
} from "@sextante/core/calculators/fondo-emergencia";
import { useFormat } from "@/shared/format/use-format";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import StatGrid from "@/shared/ui/StatGrid";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

// Message keys per option, written out (not built with a template) so the orphan-key check can see
// them and a new option without its label fails to compile.
const EMPLOYMENT_LABELS = {
  employee: "employmentOptions.employee",
  "self-employed": "employmentOptions.self-employed",
} as const satisfies Record<EmploymentType, string>;
const BASE_MONTHS_LABELS = {
  employee: "breakdown.base.employee",
  "self-employed": "breakdown.base.self-employed",
} as const satisfies Record<EmploymentType, string>;
const STABILITY_LABELS = {
  stable: "incomeStabilityOptions.stable",
  variable: "incomeStabilityOptions.variable",
} as const satisfies Record<IncomeStability, string>;

export default function EmergencyFundCalculator() {
  const t = useTranslations("calc.fondo-emergencia");
  const { formatEUR, formatNumber, formatPercent } = useFormat();

  const monthlyExpenses = useBoundNumberField("monthlyExpenses", 1500);
  const employment = useBoundOptionField<EmploymentType>("employment", "employee", EMPLOYMENT_TYPES);
  const incomeStability = useBoundOptionField<IncomeStability>("incomeStability", "stable", INCOME_STABILITY);
  const dependants = useBoundNumberField("dependants", 0);
  const currentSavings = useBoundNumberField("currentSavings", 3000);
  const monthlySaving = useBoundNumberField("monthlySaving", 300);

  const inputs = useInputs({ monthlyExpenses, employment, incomeStability, dependants, currentSavings, monthlySaving });
  const result = useMemo(() => computeEmergencyFund(inputs), [inputs]);
  const { breakdown } = result;

  let timeToTarget: string;
  if (result.monthsToTarget === null) timeToTarget = "—";
  else if (result.monthsToTarget === 0) timeToTarget = t("reached");
  else timeToTarget = formatNumber(result.monthsToTarget);

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={monthlyExpenses} step={100} min={0} />
          <SelectField
            label={t("employment")}
            value={employment.value}
            onChange={employment.set}
            options={EMPLOYMENT_TYPES.map((value) => ({ value, label: t(EMPLOYMENT_LABELS[value]) }))}
            help={t("help.employment")}
          />
          <SelectField
            label={t("incomeStability")}
            value={incomeStability.value}
            onChange={incomeStability.set}
            options={INCOME_STABILITY.map((value) => ({ value, label: t(STABILITY_LABELS[value]) }))}
            help={t("help.incomeStability")}
          />
          <NumField field={dependants} step={1} min={0} max={20} />
          <NumField field={currentSavings} step={500} min={0} />
          <NumField field={monthlySaving} step={50} min={0} />
        </>
      }
      results={
        <>
          <StatGrid columns={3}>
            <Stat label={t("targetAmount")} value={formatEUR(result.targetAmount)} highlight />
            <Stat label={t("recommendedMonths")} value={formatNumber(result.recommendedMonths)} />
            <Stat label={t("gap")} value={formatEUR(result.gap)} />
            <Stat label={t("monthsToTarget")} value={timeToTarget} />
            <Stat
              label={t("coveredMonths")}
              value={
                result.coveredMonths === null
                  ? "—"
                  : t("monthsValue", { months: Math.round(result.coveredMonths * 10) / 10 })
              }
            />
            <Stat label={t("progress")} value={formatPercent(result.progress)} />
          </StatGrid>

          {result.monthsToTarget === null && (
            <p className="rounded-xl border border-border bg-surface p-4 text-sm text-foreground">{t("noSaving")}</p>
          )}

          <section className="grid gap-2 rounded-xl border border-border bg-surface p-4 text-sm">
            <h3 className="font-semibold text-foreground">{t("breakdownTitle")}</h3>
            <ul className="grid gap-1 text-muted">
              <li>{t(BASE_MONTHS_LABELS[inputs.employment], { months: breakdown.base })}</li>
              {breakdown.variableIncome > 0 && (
                <li>{t("breakdown.variableIncome", { months: breakdown.variableIncome })}</li>
              )}
              {breakdown.dependants > 0 && <li>{t("breakdown.dependants", { months: breakdown.dependants })}</li>}
            </ul>
          </section>
        </>
      }
    />
  );
}
