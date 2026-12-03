"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeSelfEmployedTax } from "@sextante/core/calculators/irpf-autonomos";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import {
  DISABILITY_GRADES,
  JOINT_RETURN_OPTIONS,
  type DisabilityGrade,
  type JointReturnOption,
} from "@sextante/core/fiscal/irpf";
import { SELECTABLE_REGIONS, toSupportedRegion, type RegionSelection } from "@sextante/core/fiscal/regions";
import { useFormat } from "@/shared/format/use-format";
import RegionSelectField from "./RegionSelectField";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

/** Expense estimation regimes ("estimación directa simplificada" or "normal") offered by the dropdown. */
const EXPENSE_REGIMES = ["simplificada", "normal"] as const;
type ExpenseRegime = (typeof EXPENSE_REGIMES)[number];

export default function SelfEmployedTaxCalculator() {
  const t = useTranslations("calc.irpf-autonomos");
  const { formatEUR, formatPercent } = useFormat();
  // Business activity details
  const income = useBoundNumberField("income", 40000);
  const expenses = useBoundNumberField("expenses", 8000);
  const socialSecurity = useBoundNumberField("socialSecurity", 4000);
  const regime = useBoundOptionField<ExpenseRegime>("regime", "simplificada", EXPENSE_REGIMES);
  const region = useBoundOptionField<RegionSelection>("region", "", SELECTABLE_REGIONS);
  const pensionContribution = useBoundNumberField("pensionContribution", 0);
  // Personal and family situation
  const age = useBoundNumberField("age", 30);
  const jointReturn = useBoundOptionField<JointReturnOption>("jointReturn", "no", JOINT_RETURN_OPTIONS);
  const children = useBoundNumberField("children", 0);
  const childrenUnder3 = useBoundNumberField("childrenUnder3", 0);
  const ascendants = useBoundNumberField("ascendants", 0);
  const disability = useBoundOptionField<DisabilityGrade>("disability", "none", DISABILITY_GRADES);

  const inputs = useInputs({
    income,
    expenses,
    socialSecurity,
    regime,
    region,
    pensionContribution,
    age,
    jointReturn,
    children,
    childrenUnder3,
    ascendants,
    disability,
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
          <NumField field={age} min={16} max={120} step={1} />
          <SelectField
            label={t("jointReturn")}
            value={jointReturn.value}
            onChange={jointReturn.set}
            options={[
              { value: "no", label: t("jointNo") },
              { value: "yes", label: t("jointYes") },
            ]}
            help={t("help.jointReturn")}
          />
          <NumField field={children} min={0} step={1} />
          <NumField field={childrenUnder3} min={0} step={1} />
          <NumField field={ascendants} min={0} step={1} />
          <SelectField
            label={t("disability")}
            value={disability.value}
            onChange={disability.set}
            options={[
              { value: "none", label: t("disabilityNone") },
              { value: "g33", label: t("disability33") },
              { value: "g65", label: t("disability65") },
            ]}
            help={t("help.disability")}
          />
        </>
      }
      results={
        <StatGrid columns={3}>
          <Stat label={t("incomeTax")} value={formatEUR(result.incomeTax)} highlight />
          <Stat label={t("grossNetIncome")} value={formatEUR(result.grossNetIncome)} />
          {result.difficultExpenses > 0 && (
            <Stat label={t("difficultExpenses")} value={formatEUR(result.difficultExpenses)} />
          )}
          <Stat label={t("netIncome")} value={formatEUR(result.netIncome)} />
          <Stat label={t("netAfterTax")} value={formatEUR(result.netAfterTax)} />
          <Stat label={t("effectiveRate")} value={formatPercent(result.effectiveRate)} />
          <Stat label={t("marginalRate")} value={formatPercent(result.marginalRate)} />
          <Stat label={t("personalMinimum")} value={formatEUR(result.personalMinimum)} />
          <Stat label={t("taxableBase")} value={formatEUR(result.taxableBase)} />
        </StatGrid>
      }
    />
  );
}
