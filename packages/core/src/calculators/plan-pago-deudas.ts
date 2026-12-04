// Debt payoff planner: several debts paid from one monthly budget, comparing the avalanche
// (highest rate first) and snowball (smallest balance first) strategies. Pure core.
//
// Each month, for every debt with a balance: (1) interest accrues at the nominal rate / 12; (2) every
// minimum payment is paid (or the whole balance, if smaller); (3) whatever is left of the budget
// goes to the strategy's target debt, and when that one is cleared, the rest rolls to the next
// target in the same month. A cleared debt's minimum is freed, so the budget stays the same and
// the next target gets more: that roll-over is what both strategies are built on.

import { nonNegative } from "../inputs.js";
import { monthlyRate } from "./amortization.js";

export const PAYOFF_STRATEGIES = ["avalanche", "snowball"] as const;
export type PayoffStrategy = (typeof PAYOFF_STRATEGIES)[number];

export interface Debt {
  /** Outstanding balance today. */
  balance: number;
  /** Nominal annual interest rate (TIN), in percent; it accrues monthly at `annualRate / 12`. */
  annualRate: number;
  /** Minimum monthly payment the lender requires. */
  minPayment: number;
}

export interface DebtPayoffInput {
  debts: readonly Debt[];
  /** Total paid towards all the debts every month; whatever exceeds the minimums goes to the target debt. */
  monthlyBudget: number;
}

export interface PayoffEvent {
  /** Index of the debt in `debts`. */
  debt: number;
  /** Month (1-based) in which it is paid off. */
  month: number;
}

export interface StrategyResult {
  /** Months until every debt is paid; `null` if the budget never clears them (or is below the minimums). */
  monthsToDebtFree: number | null;
  /** Interest paid until debt-free; `null` when `monthsToDebtFree` is. */
  totalInterest: number | null;
  /** Everything paid (balances + interest); `null` when `monthsToDebtFree` is. */
  totalPaid: number | null;
  /** Debts in the order they are paid off. */
  payoffOrder: PayoffEvent[];
}

export interface DebtPayoffPoint {
  month: number;
  /** Total outstanding balance at the end of the month under each strategy. */
  avalanche: number;
  snowball: number;
}

export interface DebtPayoffResult {
  /** Sum of the balances today. */
  totalDebt: number;
  /** Sum of the minimum payments of the debts that still have a balance. */
  minimumsTotal: number;
  /** `true` when the budget covers every minimum payment. */
  feasible: boolean;
  /** How much the budget falls short of the minimums (0 when feasible). */
  shortfall: number;
  avalanche: StrategyResult;
  snowball: StrategyResult;
  /** Snowball interest minus avalanche interest; `null` unless both strategies finish. */
  interestSaved: number | null;
  /** Monthly totals for both strategies until both are debt-free; empty unless both finish. */
  series: DebtPayoffPoint[];
}

const NOT_DONE: StrategyResult = { monthsToDebtFree: null, totalInterest: null, totalPaid: null, payoffOrder: [] };

/** Same cap as the credit-card calculator: 100 years without clearing the debts means never. */
const MAX_MONTHS = 1200;

/** Below this a balance is floating-point noise and counts as paid. */
const PAID_EPSILON = 1e-6;

interface CleanDebt {
  index: number;
  balance: number;
  rate: number;
  annualRate: number;
  minPayment: number;
}

/**
 * Target order of each strategy, fixed at the start. Avalanche: highest rate first, ties to the
 * smaller balance. Snowball: smallest balance first, ties to the higher rate. Remaining ties keep
 * the input order.
 */
function targetOrder(debts: readonly CleanDebt[], strategy: PayoffStrategy): CleanDebt[] {
  const byRate = (a: CleanDebt, b: CleanDebt) => b.annualRate - a.annualRate;
  const byBalance = (a: CleanDebt, b: CleanDebt) => a.balance - b.balance;
  const [first, second] = strategy === "avalanche" ? [byRate, byBalance] : [byBalance, byRate];
  return [...debts].sort((a, b) => first(a, b) || second(a, b) || a.index - b.index);
}

interface Simulation {
  result: StrategyResult;
  /** Total balance at the end of each month, from month 0; empty if the debts are never cleared. */
  totals: number[];
}

function simulate(debts: readonly CleanDebt[], budget: number, strategy: PayoffStrategy): Simulation {
  const order = targetOrder(debts, strategy);
  const balances = new Map(debts.map((d) => [d.index, d.balance]));
  const totals = [debts.reduce((sum, d) => sum + d.balance, 0)];
  const payoffOrder: PayoffEvent[] = [];
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;

  while (payoffOrder.length < debts.length && month < MAX_MONTHS) {
    month++;
    let available = budget;
    for (const debt of debts) {
      const balance = balances.get(debt.index) ?? 0;
      if (balance <= 0) continue;
      const interest = balance * debt.rate;
      totalInterest += interest;
      const minimum = Math.min(debt.minPayment, balance + interest);
      available -= minimum;
      balances.set(debt.index, balance + interest - minimum);
    }
    for (const debt of order) {
      const balance = balances.get(debt.index) ?? 0;
      if (balance <= 0 && payoffOrder.some((e) => e.debt === debt.index)) continue;
      const extra = Math.min(Math.max(0, available), balance);
      available -= extra;
      const remaining = balance - extra;
      if (remaining <= PAID_EPSILON) {
        balances.set(debt.index, 0);
        payoffOrder.push({ debt: debt.index, month });
      } else {
        balances.set(debt.index, remaining);
      }
    }
    totalPaid += budget - Math.max(0, available);
    totals.push([...balances.values()].reduce((sum, b) => sum + b, 0));
  }

  if (payoffOrder.length < debts.length) return { result: NOT_DONE, totals: [] };
  return { result: { monthsToDebtFree: month, totalInterest, totalPaid, payoffOrder }, totals };
}

export function computeDebtPayoff(input: DebtPayoffInput): DebtPayoffResult {
  const debts: CleanDebt[] = input.debts
    .map((debt, index) => ({
      index,
      balance: nonNegative(debt.balance),
      annualRate: nonNegative(debt.annualRate),
      rate: monthlyRate(nonNegative(debt.annualRate)),
      minPayment: nonNegative(debt.minPayment),
    }))
    .filter((debt) => debt.balance > 0);
  const budget = nonNegative(input.monthlyBudget);
  const totalDebt = debts.reduce((sum, d) => sum + d.balance, 0);
  const minimumsTotal = debts.reduce((sum, d) => sum + d.minPayment, 0);

  const feasible = budget >= minimumsTotal;
  const notSimulated: Simulation = { result: NOT_DONE, totals: [] };
  // Below the minimums the plan is not a plan: the lender would charge arrears, which this does not model.
  const avalanche = feasible ? simulate(debts, budget, "avalanche") : notSimulated;
  const snowball = feasible ? simulate(debts, budget, "snowball") : notSimulated;
  const bothDone = avalanche.totals.length > 0 && snowball.totals.length > 0;
  const length = Math.max(avalanche.totals.length, snowball.totals.length);
  const series: DebtPayoffPoint[] = bothDone
    ? Array.from({ length }, (_, month) => ({
        month,
        avalanche: avalanche.totals[month] ?? 0,
        snowball: snowball.totals[month] ?? 0,
      }))
    : [];

  return {
    totalDebt,
    minimumsTotal,
    feasible,
    shortfall: Math.max(0, minimumsTotal - budget),
    avalanche: avalanche.result,
    snowball: snowball.result,
    interestSaved:
      avalanche.result.totalInterest !== null && snowball.result.totalInterest !== null
        ? snowball.result.totalInterest - avalanche.result.totalInterest
        : null,
    series,
  };
}
