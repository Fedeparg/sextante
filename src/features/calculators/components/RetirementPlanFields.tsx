"use client";

import { DEFAULT_GUARDRAIL_DRAWDOWN, type MonteCarloInput } from "@sextante/core/calculators/fire-montecarlo";
import {
  DEFAULT_CURRENT_AGE,
  DEFAULT_PART_TIME_UNTIL_AGE,
  DEFAULT_STATE_PENSION_AGE,
  MAX_AGE,
  type RetirementPlanInput,
} from "@sextante/core/calculators/fire-plan";
import { useTranslations } from "next-intl";
import { FieldGroupTitle } from "./CalculatorLayout";
import { useBoundNumberField, useCalculatorSlug, type FieldBinding } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

// Retirement-plan fields shared by the FIRE calculator and the Monte Carlo simulator, with labels
// from each calculator's own namespace (`NumField`).
//
// The URL keys are the MCP field names and each switch is the number itself (0 = off: no income, no
// tax, fixed spending). Saved scenarios store every field, defaults included, and
// `list_saved_scenarios` tells MCP clients to reuse them with `calculate`: a FIRE scenario saved
// here therefore validates against the MCP schema as is, and an "off" field stays off there too.
// Links and scenarios saved before these fields existed give the same result as before.

type PlanFields = {
  currentAge: FieldBinding<number>;
  statePensionMonthly: FieldBinding<number>;
  statePensionAge: FieldBinding<number>;
  partTimeMonthly: FieldBinding<number>;
  partTimeUntilAge: FieldBinding<number>;
  withdrawalGainShare: FieldBinding<number>;
};

/**
 * Bound fields for other income and the tax on withdrawals, plus the core input they produce
 * (stable identity while no value changes). `hasIncome`: a pension or part-time work, which make the
 * target depend on the retirement year; `active`: anything that changes the classic plan.
 */
export function useRetirementPlanFields(): {
  fields: PlanFields;
  plan: RetirementPlanInput;
  hasIncome: boolean;
  active: boolean;
} {
  const fields: PlanFields = {
    currentAge: useBoundNumberField("currentAge", DEFAULT_CURRENT_AGE),
    statePensionMonthly: useBoundNumberField("statePensionMonthly", 0),
    statePensionAge: useBoundNumberField("statePensionAge", DEFAULT_STATE_PENSION_AGE),
    partTimeMonthly: useBoundNumberField("partTimeMonthly", 0),
    partTimeUntilAge: useBoundNumberField("partTimeUntilAge", DEFAULT_PART_TIME_UNTIL_AGE),
    withdrawalGainShare: useBoundNumberField("withdrawalGainShare", 0),
  };
  const plan = useInputs(fields);
  const hasIncome = plan.statePensionMonthly > 0 || plan.partTimeMonthly > 0;
  return { fields, plan, hasIncome, active: hasIncome || plan.withdrawalGainShare > 0 };
}

export function RetirementPlanFields({ fields }: { fields: PlanFields }) {
  const calculatorSlug = useCalculatorSlug();
  const t = useTranslations(`calc.${calculatorSlug}`);

  return (
    <>
      <FieldGroupTitle className="col-span-full border-t border-border pt-4">{t("planTitle")}</FieldGroupTitle>
      <NumField field={fields.currentAge} min={0} max={MAX_AGE} step={1} />
      <NumField field={fields.statePensionMonthly} min={0} step={100} />
      <NumField field={fields.statePensionAge} min={0} max={MAX_AGE} step={1} />
      <NumField field={fields.partTimeMonthly} min={0} step={100} />
      <NumField field={fields.partTimeUntilAge} min={0} max={MAX_AGE} step={1} />
      <NumField field={fields.withdrawalGainShare} min={0} max={100} step={5} />
    </>
  );
}

type GuardrailFields = {
  guardrailCut: FieldBinding<number>;
  guardrailDrawdown: FieldBinding<number>;
};

type GuardrailInput = Pick<MonteCarloInput, "guardrailCut" | "guardrailDrawdown">;

/** Bound fields for the Monte Carlo's flexible spending (cut 0 = fixed spending) and the core input. */
export function useGuardrailFields(): { fields: GuardrailFields; guardrail: GuardrailInput } {
  const fields: GuardrailFields = {
    guardrailCut: useBoundNumberField("guardrailCut", 0),
    guardrailDrawdown: useBoundNumberField("guardrailDrawdown", DEFAULT_GUARDRAIL_DRAWDOWN),
  };
  return { fields, guardrail: useInputs(fields) };
}

export function GuardrailFields({ fields }: { fields: GuardrailFields }) {
  return (
    <>
      <NumField field={fields.guardrailCut} min={0} max={100} step={5} />
      {/* The trigger only matters with a cut; its value is kept in the URL meanwhile. */}
      {fields.guardrailCut.value > 0 && <NumField field={fields.guardrailDrawdown} min={0} max={100} step={5} />}
    </>
  );
}
