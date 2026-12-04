// Emergency fund: how many months of essential expenses to keep aside for the household's
// situation, how far current savings are from that, and how long the monthly saving takes to
// close the gap. Pure core.

import { nonNegative } from "../inputs.js";

export const EMPLOYMENT_TYPES = ["employee", "self-employed"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const INCOME_STABILITY = ["stable", "variable"] as const;
export type IncomeStability = (typeof INCOME_STABILITY)[number];

/**
 * Months of essential expenses by situation. A Sextante rule of thumb, not a published table: it
 * builds on the usual 3-to-6-month guidance with 3 for an employee and 6 for the self-employed
 * (no unemployment benefit by default, irregular collections), then adds 3 with a variable income
 * and one per dependant up to 3. Range: 3 to 12.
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
  /** Percentage of the target already saved, from 0 to 100. */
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

/** Relative tolerance for whole months: 0.3 / 0.1 is 3.0000000000000004 in binary, still 3 months. */
const MONTHS_EPSILON = 1e-9;

export function computeEmergencyFund(input: EmergencyFundInput): EmergencyFundResult {
  const breakdown = recommendedBreakdown(input);
  const recommendedMonths = breakdown.base + breakdown.variableIncome + breakdown.dependants;
  const expenses = nonNegative(input.monthlyExpenses);
  const saved = nonNegative(input.currentSavings);
  const saving = nonNegative(input.monthlySaving);

  const targetAmount = recommendedMonths * expenses;
  const gap = Math.max(0, targetAmount - saved);
  let monthsToTarget: number | null = null;
  if (gap === 0) monthsToTarget = 0;
  else if (saving > 0) {
    // A tiny saving against a big gap can overflow to Infinity: that is "never" too.
    const months = Math.ceil(gap / saving - MONTHS_EPSILON);
    monthsToTarget = Number.isFinite(months) ? months : null;
  }

  return {
    recommendedMonths,
    breakdown,
    targetAmount,
    gap,
    coveredMonths: expenses > 0 ? saved / expenses : null,
    progress: targetAmount > 0 ? Math.min(100, (saved / targetAmount) * 100) : 100,
    monthsToTarget,
  };
}
