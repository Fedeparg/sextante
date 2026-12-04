"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeSelfEmployedTax } from "@sextante/core/calculators/irpf-autonomos";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import { SELECTABLE_REGIONS, toSupportedRegion, type RegionSelection } from "@sextante/core/fiscal/regions";
import { useFormat } from "@/shared/format/use-format";
import RegionPrompt from "./RegionPrompt";
import RegionSelectField from "./RegionSelectField";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { PersonalCircumstancesFields, usePersonalCircumstances } from "./PersonalCircumstances";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

/** Expense estimation regimes ("estimación directa simplificada" or "normal") offered by the dropdown. */
const EXPENSE_REGIMES = ["simplificada", "normal"] as const;
type ExpenseRegime = (typeof EXPENSE_REGIMES)[number];

export default function SelfEmployedTaxCalculator() {
  const t = useTranslations("calc.irpf-autonomos");
  // One money format for the whole result block (see `formatEURColumn`).
  const { formatEURColumn, formatPercent } = useFormat();
  // Business activity details
  const income = useBoundNumberField("income", 40000);
  const expenses = useBoundNumberField("expenses", 8000);
  const socialSecurity = useBoundNumberField("socialSecurity", 4000);
  const regime = useBoundOptionField<ExpenseRegime>("regime", "simplificada", EXPENSE_REGIMES);
  const region = useBoundOptionField<RegionSelection>("region", "", SELECTABLE_REGIONS);
  const pensionContribution = useBoundNumberField("pensionContribution", 0);
  // Personal and family situation
  const personal = usePersonalCircumstances();

  const inputs = useInputs({
    income,
    expenses,
    socialSecurity,
    regime,
    region,
    pensionContribution,
    ...personal,
  });
  const result = useMemo(
    () =>
      computeSelfEmployedTax({
        ...inputs,
        simplifiedRegime: inputs.regime === "simplificada",
        region: toSupportedRegion(inputs.region),
        jointReturn: inputs.jointReturn === "yes",
      }),
    [inputs],
  );

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice>{t("note", { year: FISCAL_YEAR_LABEL })}</Notice>}
      inputs={
        <>
          <NumField field={income} step={1000} />
          <NumField field={expenses} step={500} />
          <NumField field={socialSecurity} step={250} />
          <SelectField
            label={t("regime")}
            value={regime.value}
            onChange={regime.set}
            options={[
              { value: "simplificada", label: t("regimeSimplified") },
              { value: "normal", label: t("regimeNormal") },
            ]}
            help={t("help.regime")}
          />
          <NumField field={pensionContribution} step={100} />
          <RegionSelectField value={region.value} onChange={region.set} />
          <PersonalCircumstancesFields fields={personal} />
        </>
      }
      results={
        <>
          <RegionPrompt value={region.value} />
          <StatGrid columns={3}>
            <Stat label={t("incomeTax")} value={formatEURColumn(result.incomeTax)} highlight />
            <Stat label={t("grossNetIncome")} value={formatEURColumn(result.grossNetIncome)} />
            {result.difficultExpenses > 0 && (
              <Stat label={t("difficultExpenses")} value={formatEURColumn(result.difficultExpenses)} />
            )}
            <Stat label={t("netIncome")} value={formatEURColumn(result.netIncome)} />
            <Stat label={t("netAfterTax")} value={formatEURColumn(result.netAfterTax)} />
            <Stat label={t("effectiveRate")} value={formatPercent(result.effectiveRate)} />
            <Stat label={t("marginalRate")} value={formatPercent(result.marginalRate)} />
            <Stat label={t("personalMinimum")} value={formatEURColumn(result.personalMinimum)} />
            <Stat label={t("taxableBase")} value={formatEURColumn(result.taxableBase)} />
          </StatGrid>
        </>
      }
    />
  );
}
