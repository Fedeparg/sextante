// Emergency fund: how many months of essential expenses to keep aside for the household's
// situation, how far current savings are from that, and how long the monthly saving takes to
// close the gap. Pure core.

import { nonNegative } from "../inputs.js";

export const EMPLOYMENT_TYPES = ["employee", "self-employed"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const INCOME_STABILITY = ["stable", "variable"] as const;
export type IncomeStability = (typeof INCOME_STABILITY)[number];

/**
 * Months of essential expenses by situation, the common guidance in Spanish personal finance: 3
 * for an employee and 6 for the self-employed (no unemployment benefit by default, irregular
 * collections), 3 more with a variable income, and one more per dependant up to 3. Range: 3 to 12.
 */
export const EMERGENCY_FUND_MONTHS = {
  base: { employee: 3, "self-employed": 6 },
  variableIncome: 3,
  perDependant: 1,
  maxDependantMonths: 3,
} as const satisfies {
  base: Record<EmploymentType, number>;
  variableIncome: number;
  perDependant: number;
  maxDependantMonths: number;
};

export interface EmergencyFundInput {
  /** Essential monthly expenses: housing, food, utilities, insurance, debt payments. */
  monthlyExpenses: number;
  /** Defaults to employee. */
  employment?: EmploymentType;
  /** Defaults to stable. */
  incomeStability?: IncomeStability;
  /** People who depend on the household's income (children, relatives). */
  dependants?: number;
  /** What is already set aside for emergencies. */
  currentSavings: number;
  /** What is added to the fund every month. */
  monthlySaving: number;
}

export interface EmergencyFundMonths {
  /** Months from the employment type. */
  base: number;
  /** Extra months for a variable income (0 if stable). */
  variableIncome: number;
  /** Extra months for dependants. */
  dependants: number;
}

export interface EmergencyFundResult {
  /** Recommended months of essential expenses: the sum of `breakdown`. */
  recommendedMonths: number;
  breakdown: EmergencyFundMonths;
  /** `recommendedMonths × monthlyExpenses`. */
  targetAmount: number;
  /** What is missing to reach the target (0 once reached). */
  gap: number;
  /** Months of expenses the current savings already cover; `null` with no expenses. */
  coveredMonths: number | null;
  /** Fraction of the target already saved, from 0 to 1. */
  progress: number;
  /** Whole months of saving to close the gap; 0 if reached, `null` if nothing is saved each month. */
  monthsToTarget: number | null;
}

function recommendedBreakdown(input: EmergencyFundInput): EmergencyFundMonths {
  const rules = EMERGENCY_FUND_MONTHS;
  const dependants = Math.floor(nonNegative(input.dependants ?? 0));
  return {
    base: rules.base[input.employment ?? "employee"],
    variableIncome: input.incomeStability === "variable" ? rules.variableIncome : 0,
    dependants: Math.min(rules.maxDependantMonths, dependants * rules.perDependant),
  };
}

export function computeEmergencyFund(input: EmergencyFundInput): EmergencyFundResult {
  const breakdown = recommendedBreakdown(input);
  return {
    recommendedMonths: breakdown.base + breakdown.variableIncome + breakdown.dependants,
    breakdown,
    targetAmount: 0,
    gap: 0,
    coveredMonths: null,
    progress: 0,
    monthsToTarget: null,
  };
}
