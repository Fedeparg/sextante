"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { DEFAULT_GUARDRAIL_DRAWDOWN, type MonteCarloInput } from "@sextante/core/calculators/fire-montecarlo";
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
//
// The number fields gated by a select (gain share, spending cut and its trigger) use URL keys that
// differ from the MCP field names on purpose: saved scenarios store every field, defaults included,
// and `list_saved_scenarios` tells MCP clients to reuse them with `calculate`. Under the MCP names, a
// scenario saved with the tax off would still carry `withdrawalGainShare: 50` and switch it on.

const TAX_MODES = ["none", "savings"] as const;
type TaxMode = (typeof TAX_MODES)[number];
/** Gain share suggested when the tax is turned on: a middle value until the user enters theirs. */
const DEFAULT_GAIN_SHARE = 50;

const SPENDING_RULES = ["fixed", "guardrail"] as const;
type SpendingRule = (typeof SPENDING_RULES)[number];
/** Cut suggested when flexible spending is turned on. */
const DEFAULT_GUARDRAIL_CUT = 10;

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
  const withdrawalGainShare = useBoundNumberField("gainShare", DEFAULT_GAIN_SHARE);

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

type GuardrailFields = {
  spendingRule: FieldBinding<SpendingRule>;
  guardrailCut: FieldBinding<number>;
  guardrailDrawdown: FieldBinding<number>;
};

type GuardrailInput = Pick<MonteCarloInput, "guardrailCut" | "guardrailDrawdown">;

/** Bound fields for the Monte Carlo's flexible spending and the core input they produce. */
export function useGuardrailFields(): { fields: GuardrailFields; guardrail: GuardrailInput } {
  const spendingRule = useBoundOptionField<SpendingRule>("spendingRule", "fixed", SPENDING_RULES);
  const guardrailCut = useBoundNumberField("spendingCut", DEFAULT_GUARDRAIL_CUT);
  const guardrailDrawdown = useBoundNumberField("cutDrawdown", DEFAULT_GUARDRAIL_DRAWDOWN);

  const fields: GuardrailFields = { spendingRule, guardrailCut, guardrailDrawdown };
  const values = useInputs(fields);
  const guardrail = useMemo<GuardrailInput>(
    () =>
      values.spendingRule === "guardrail"
        ? { guardrailCut: values.guardrailCut, guardrailDrawdown: values.guardrailDrawdown }
        : {},
    [values],
  );
  return { fields, guardrail };
}

export function GuardrailFields({ fields }: { fields: GuardrailFields }) {
  const calculatorSlug = useCalculatorSlug();
  const t = useTranslations(`calc.${calculatorSlug}`);
  const { spendingRule } = fields;

  return (
    <>
      <SelectField
        label={t(spendingRule.key)}
        value={spendingRule.value}
        onChange={spendingRule.set}
        options={SPENDING_RULES.map((rule) => ({ value: rule, label: t(`spendingRules.${rule}`) }))}
        help={t(`help.${spendingRule.key}`)}
      />
      {spendingRule.value === "guardrail" && (
        <>
          <NumField field={fields.guardrailCut} min={0} max={100} step={5} />
          <NumField field={fields.guardrailDrawdown} min={0} max={100} step={5} />
        </>
      )}
    </>
  );
}
