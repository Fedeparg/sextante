"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  DEFAULT_CURRENT_AGE,
  DEFAULT_PART_TIME_UNTIL_AGE,
  DEFAULT_STATE_PENSION_AGE,
  MAX_AGE,
  type RetirementPlanInput,
} from "@sextante/core/calculators/fire-plan";
import SelectField from "@/shared/ui/SelectField";
import { useBoundNumberField, useBoundOptionField, useCalculatorSlug, type FieldBinding } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

// Retirement-plan fields shared by the FIRE calculator and the Monte Carlo simulator: same URL keys
// (so a link carries over between them) and labels from each calculator's own namespace (`NumField`).
// Every field starts "off" (zero income, no tax, fixed spending), so links and scenarios saved
// before these fields existed give the same result as before.

const TAX_MODES = ["none", "savings"] as const;
type TaxMode = (typeof TAX_MODES)[number];
/** Gain share suggested when the tax is turned on: a middle value until the user enters theirs. */
const DEFAULT_GAIN_SHARE = 50;

type PlanFields = {
  currentAge: FieldBinding<number>;
  statePensionMonthly: FieldBinding<number>;
  statePensionAge: FieldBinding<number>;
  partTimeMonthly: FieldBinding<number>;
  partTimeUntilAge: FieldBinding<number>;
  withdrawalTax: FieldBinding<TaxMode>;
  withdrawalGainShare: FieldBinding<number>;
};

/**
 * Bound fields for other income and the tax on withdrawals, plus the core input they produce
 * (stable identity while no value changes). `active` says whether the plan changes anything.
 */
export function useRetirementPlanFields(): { fields: PlanFields; plan: RetirementPlanInput; active: boolean } {
  const currentAge = useBoundNumberField("currentAge", DEFAULT_CURRENT_AGE);
  const statePensionMonthly = useBoundNumberField("statePensionMonthly", 0);
  const statePensionAge = useBoundNumberField("statePensionAge", DEFAULT_STATE_PENSION_AGE);
  const partTimeMonthly = useBoundNumberField("partTimeMonthly", 0);
  const partTimeUntilAge = useBoundNumberField("partTimeUntilAge", DEFAULT_PART_TIME_UNTIL_AGE);
  const withdrawalTax = useBoundOptionField<TaxMode>("withdrawalTax", "none", TAX_MODES);
  const withdrawalGainShare = useBoundNumberField("withdrawalGainShare", DEFAULT_GAIN_SHARE);

  const fields: PlanFields = {
    currentAge,
    statePensionMonthly,
    statePensionAge,
    partTimeMonthly,
    partTimeUntilAge,
    withdrawalTax,
    withdrawalGainShare,
  };
  const values = useInputs(fields);
  const plan = useMemo<RetirementPlanInput>(() => {
    const { withdrawalTax: tax, withdrawalGainShare: gainShare, ...incomes } = values;
    // With the tax off the share stays in the URL but nothing is taxed.
    return { ...incomes, withdrawalGainShare: tax === "savings" ? gainShare : 0 };
  }, [values]);
  const active = values.statePensionMonthly > 0 || values.partTimeMonthly > 0 || values.withdrawalTax === "savings";

  return { fields, plan, active };
}

/** Section heading spanning the whole field grid. */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="col-span-full border-t border-border pt-4 text-xs font-semibold uppercase tracking-wide text-muted">
      {children}
    </h3>
  );
}

export function RetirementPlanFields({ fields }: { fields: PlanFields }) {
  const calculatorSlug = useCalculatorSlug();
  const t = useTranslations(`calc.${calculatorSlug}`);
  const { withdrawalTax } = fields;

  return (
    <>
      <SectionTitle>{t("planTitle")}</SectionTitle>
      <NumField field={fields.currentAge} min={0} max={MAX_AGE} step={1} />
      <NumField field={fields.statePensionMonthly} min={0} step={100} />
      <NumField field={fields.statePensionAge} min={0} max={MAX_AGE} step={1} />
      <NumField field={fields.partTimeMonthly} min={0} step={100} />
      <NumField field={fields.partTimeUntilAge} min={0} max={MAX_AGE} step={1} />
      <SelectField
        label={t(withdrawalTax.key)}
        value={withdrawalTax.value}
        onChange={withdrawalTax.set}
        options={TAX_MODES.map((mode) => ({ value: mode, label: t(`withdrawalTaxModes.${mode}`) }))}
        help={t(`help.${withdrawalTax.key}`)}
      />
      {/* Only meaningful with the tax on; its value is kept in the URL meanwhile. */}
      {withdrawalTax.value === "savings" && <NumField field={fields.withdrawalGainShare} min={0} max={100} step={5} />}
    </>
  );
}
