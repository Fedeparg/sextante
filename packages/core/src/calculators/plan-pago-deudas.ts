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
  /** Sum of the minimum payments of the debts with a balance, each capped at what is owed after a month's interest. */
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

/** A shortfall under half a cent is floating-point noise (0.1 + 0.2 > 0.3), not a real one. */
const CENT_TOLERANCE = 0.005;

/** Below this a balance is floating-point noise and counts as paid. */
const PAID_EPSILON = 1e-6;

interface CleanDebt {
  /** Position in the caller's `debts` (zero-balance debts are dropped, so positions shift). */
  index: number;
  balance: number;
  rate: number;
  annualRate: number;
  minPayment: number;
}

/**
 * Target order of each strategy, fixed at the start. Avalanche: highest rate first, ties to the
 * smaller balance. Snowball: smallest balance first, ties to the higher rate. Remaining ties keep
 * the input order. Returns positions in `debts`.
 */
function targetOrder(debts: readonly CleanDebt[], strategy: PayoffStrategy): number[] {
  const byRate = (a: CleanDebt, b: CleanDebt) => b.annualRate - a.annualRate;
  const byBalance = (a: CleanDebt, b: CleanDebt) => a.balance - b.balance;
  const [first, second] = strategy === "avalanche" ? [byRate, byBalance] : [byBalance, byRate];
  return debts
    .map((debt, position) => ({ debt, position }))
    .sort((a, b) => first(a.debt, b.debt) || second(a.debt, b.debt) || a.position - b.position)
    .map(({ position }) => position);
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

interface Simulation {
  result: StrategyResult;
  /** Total balance at the end of each month, from month 0; empty if the debts are never cleared. */
  totals: number[];
}

function simulate(debts: readonly CleanDebt[], budget: number, strategy: PayoffStrategy): Simulation {
  const order = targetOrder(debts, strategy);
  const balances = debts.map((d) => d.balance);
  const totals = [sum(balances)];
  const payoffOrder: PayoffEvent[] = [];
  const paid = new Set<number>();
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;

  while (paid.size < debts.length && month < MAX_MONTHS) {
    month++;
    let available = budget;
    // (1) interest and (2) minimums, on every debt still owed.
    debts.forEach((debt, i) => {
      const balance = balances[i] ?? 0;
      if (paid.has(i)) return;
      const interest = balance * debt.rate;
      const minimum = Math.min(debt.minPayment, balance + interest);
      totalInterest += interest;
      available -= minimum;
      balances[i] = balance + interest - minimum;
    });
    // (3) the rest of the budget, target by target; a debt cleared by its own minimum is recorded
    // here too, in this month.
    for (const i of order) {
      if (paid.has(i)) continue;
      const extra = Math.min(Math.max(0, available), balances[i] ?? 0);
      available -= extra;
      balances[i] = (balances[i] ?? 0) - extra;
      if ((balances[i] ?? 0) <= PAID_EPSILON) {
        balances[i] = 0;
        paid.add(i);
        payoffOrder.push({ debt: debts[i]?.index ?? i, month });
      }
    }
    totalPaid += budget - available;
    totals.push(sum(balances));
  }

  if (paid.size < debts.length) return { result: NOT_DONE, totals: [] };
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
  const totalDebt = sum(debts.map((d) => d.balance));
  // A minimum above what is owed after a month's interest only asks for what is owed (the
  // simulation pays `min(minPayment, balance + interest)`), so feasibility uses the same cap.
  const minimumsTotal = sum(debts.map((d) => Math.min(d.minPayment, d.balance * (1 + d.rate))));

  const feasible = budget + CENT_TOLERANCE >= minimumsTotal;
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
    shortfall: feasible ? 0 : minimumsTotal - budget,
    avalanche: avalanche.result,
    snowball: snowball.result,
    interestSaved:
      avalanche.result.totalInterest !== null && snowball.result.totalInterest !== null
        ? snowball.result.totalInterest - avalanche.result.totalInterest
        : null,
    series,
  };
}
