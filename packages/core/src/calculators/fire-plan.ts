// Retirement plan shared by the FIRE calculator and the Monte Carlo simulator: what the portfolio
// must pay each year once retired, and the wealth needed to retire in a given year. Pure core.
//
// Everything is in today's euros (real terms), like the spending, so the incomes keep their
// purchasing power (the state pension is revalued with the CPI).
//
// Timeline: simulation year `y` (1 = the year starting today) is lived at age `currentAge + y − 1`.
// An income is paid in a year when that age is within its range: the state pension from
// `statePensionAge`, part-time work while younger than `partTimeUntilAge`.
//
// Withdrawal of year y = spending − incomes paid that year (never below 0), grossed up so that,
// after the savings-base tax (base del ahorro) on its gain share, it still covers that net
// (`grossUpForSavingsTax`, scale `IRPF_SAVINGS_SCALE`, arts. 66 and 76 LIRPF).
//
// Target (the FIRE number when retiring at the end of year t), with w the withdrawal rate:
//   T(t) = W(t + 1) + (1 − w) · T(t + 1)    while incomes still change ahead,
//   T(t) = W_steady / w                     once they no longer change.
// That is the present value of every future withdrawal, paid at the start of each year, at the
// discount rate w / (1 − w): the rate at which the classic rule (spending / w) is exactly that
// present value. So a constant stream gives back the classic FIRE number, and with a constant
// real return r ≥ w / (1 − w) the plan never runs out, the same condition as the classic rule.

import { finiteOr, nonNegative } from "../inputs.js";
import { grossUpForSavingsTax } from "../fiscal/savings-tax.js";

export interface RetirementPlanInput {
  /** Age today; it places the incomes in time. Default `DEFAULT_CURRENT_AGE`. */
  currentAge?: number;
  /** Net state pension per payment (14 a year), in today's euros. 0 or missing: none. */
  statePensionMonthly?: number;
  /** Age from which the pension is paid. Default `DEFAULT_STATE_PENSION_AGE`. */
  statePensionAge?: number;
  /** Net monthly income from part-time work once retired (12 a year), in today's euros. */
  partTimeMonthly?: number;
  /** Age at which the part-time work ends. Default `DEFAULT_PART_TIME_UNTIL_AGE`. */
  partTimeUntilAge?: number;
  /**
   * Share (%) of each withdrawal that is a realised capital gain, taxed under the savings scale;
   * the rest returns cost basis. 0 or missing: withdrawals are not taxed.
   */
  withdrawalGainShare?: number;
}

export const DEFAULT_CURRENT_AGE = 35;
/**
 * Ordinary retirement age from 2027 with less than 38 years and 6 months contributed (65 with at least
 * that), art. 205.1.a LGSS. Source: Seguridad Social, "Jubilación ordinaria" (seg-social.es).
 */
export const DEFAULT_STATE_PENSION_AGE = 67;
/** Part-time work bridges to the pension by default (Barista FIRE): the same age as `DEFAULT_STATE_PENSION_AGE`. */
export const DEFAULT_PART_TIME_UNTIL_AGE = 67;
/**
 * Contributory retirement pensions are paid in 14 instalments: 12 monthly plus the June and November
 * extras (RD 1647/1997; Revista de la Seguridad Social, 10/06/2022). Occupational-accident pensions,
 * paid in 12 with the extras prorated, are not modelled.
 */
export const STATE_PENSION_PAYMENTS = 14;
const MONTHS = 12;
/** Cap for the ages: keeps the plan's timeline bounded whatever the input. */
export const MAX_AGE = 120;

export interface RetirementPlan {
  /** Gross withdrawal at the start of simulation year `year` (≥ 1) if retired by then. */
  readonly withdrawalAt: (year: number) => number;
  /** First year from which the withdrawal no longer changes. */
  readonly steadyYear: number;
}

const age = (value: number | undefined, fallback: number): number =>
  Math.min(MAX_AGE, Math.max(0, finiteOr(value ?? fallback, fallback)));

/** The withdrawals for `spending` (annual, ≥ 0) under the plan's incomes and tax. */
export function retirementPlan(spending: number, input: RetirementPlanInput): RetirementPlan {
  const currentAge = age(input.currentAge, DEFAULT_CURRENT_AGE);
  const pension = nonNegative(input.statePensionMonthly ?? 0) * STATE_PENSION_PAYMENTS;
  const pensionAge = age(input.statePensionAge, DEFAULT_STATE_PENSION_AGE);
  const partTime = nonNegative(input.partTimeMonthly ?? 0) * MONTHS;
  const partTimeUntilAge = age(input.partTimeUntilAge, DEFAULT_PART_TIME_UNTIL_AGE);
  const gainShare = input.withdrawalGainShare ?? 0;

  const withdrawalAt = (year: number): number => {
    const ageThatYear = currentAge + year - 1;
    let income = 0;
    if (pension > 0 && ageThatYear >= pensionAge) income += pension;
    if (partTime > 0 && ageThatYear < partTimeUntilAge) income += partTime;
    // Without income the spending passes through untouched (no `− 0`), and so does the gross-up
    // without tax: the classic plan stays bit for bit the same.
    const net = income === 0 ? spending : Math.max(0, spending - income);
    return grossUpForSavingsTax(net, gainShare);
  };

  // The last age at which an income starts or stops; from the year lived at it, nothing changes.
  let lastChangeAge = -Infinity;
  if (pension > 0) lastChangeAge = pensionAge;
  if (partTime > 0) lastChangeAge = Math.max(lastChangeAge, partTimeUntilAge);
  const steadyYear = Math.max(1, Math.ceil(lastChangeAge - currentAge + 1));

  return { withdrawalAt, steadyYear };
}

/**
 * Target wealth to retire at the end of each year `t` from 0 to `lastYear` (see the header). The
 * withdrawal rate is in base 100 and must be positive.
 */
export function retirementTargets(plan: RetirementPlan, withdrawalRatePct: number, lastYear: number): Float64Array {
  const rate = withdrawalRatePct / 100;
  const keep = Math.max(0, 1 - rate);
  const steadyTarget = plan.withdrawalAt(plan.steadyYear) / rate;
  const targets = new Float64Array(lastYear + 1);

  // Backwards from the last year that still needs the recursion: T(steadyYear − 1) is the steady one.
  let next = steadyTarget;
  for (let t = Math.max(lastYear, plan.steadyYear - 1); t >= 0; t--) {
    const target = t >= plan.steadyYear - 1 ? steadyTarget : plan.withdrawalAt(t + 1) + keep * next;
    if (t <= lastYear) targets[t] = target;
    next = target;
  }
  return targets;
}
