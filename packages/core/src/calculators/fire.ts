// Financial independence (FIRE): accumulation with `project` plus the target. FIRE number = annual spending /
// withdrawal rate (4% → 25x). With other income (state pension, part-time work) or the savings-base tax
// on withdrawals, the target depends on the year you retire (`fire-plan.ts`): FIRE is the first year
// whose wealth covers that year's target.

import { itemAt } from "../arrays.js";
import { project, type Frequency, type ProjectionPoint } from "../projection.js";
import { retirementPlan, retirementTargets, type RetirementPlanInput } from "./fire-plan.js";

export interface FireInput extends RetirementPlanInput {
  annualExpenses: number;
  currentSavings: number;
  savings: number;
  frequency?: Frequency;
  /** Expected real annual return, in base 100. */
  annualReturn: number;
  withdrawalRate: number;
  savingsGrowth?: number;
}

export interface FireYearPoint extends ProjectionPoint {
  /** Wealth needed to retire at the end of this year. */
  target: number;
}

export interface FireResult {
  /** The target in the year FIRE is reached; if it is not reached, the one for retiring today. */
  fireNumber: number;
  yearsToFire: number | null;
  series: FireYearPoint[];
}

/** The 4% rule, in base 100: default safe withdrawal rate (also used by `ahorro-jubilacion`). */
export const SAFE_WITHDRAWAL_RATE_PERCENT = 4;

/** Maximum horizon (years) over which we search for reaching the FIRE number. */
export const FIRE_SEARCH_MAX_YEARS = 60;

/**
 * Wealth needed to retire at the end of each year from 0 to `FIRE_SEARCH_MAX_YEARS` (see
 * `fire-plan.ts`); a withdrawal rate ≤ 0 falls back to `SAFE_WITHDRAWAL_RATE_PERCENT`. Without
 * other income or tax every year's target is `annualExpenses / (withdrawalRate / 100)`, bit for bit.
 */
export function fireTargets(annualExpenses: number, withdrawalRate: number, plan: RetirementPlanInput): Float64Array {
  const rate = withdrawalRate > 0 ? withdrawalRate : SAFE_WITHDRAWAL_RATE_PERCENT;
  return retirementTargets(retirementPlan(annualExpenses, plan), rate, FIRE_SEARCH_MAX_YEARS);
}

export function computeFire(input: FireInput): FireResult {
  const annualExpenses = Math.max(0, input.annualExpenses || 0);
  const targets = fireTargets(annualExpenses, input.withdrawalRate, input);

  const projection = project({
    initial: input.currentSavings,
    contribution: input.savings,
    frequency: input.frequency ?? "monthly",
    annualRate: input.annualReturn,
    years: FIRE_SEARCH_MAX_YEARS,
    contributionGrowth: input.savingsGrowth,
  });

  const series: FireYearPoint[] = projection.series.map((p) => ({ ...p, target: itemAt(targets, p.year) }));
  const yearsToFire = series.find((p) => p.value >= p.target)?.year ?? null;
  const fireNumber = itemAt(targets, yearsToFire ?? 0);

  // trim the chart a few years after the target is reached
  const trimmed = yearsToFire === null ? series : series.filter((p) => p.year <= yearsToFire + 3);

  return { fireNumber, yearsToFire, series: trimmed };
}
