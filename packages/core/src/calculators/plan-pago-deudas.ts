// Debt payoff planner: several debts paid from one monthly budget, comparing the avalanche
// (highest rate first) and snowball (smallest balance first) strategies. Pure core.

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

export function computeDebtPayoff(_input: DebtPayoffInput): DebtPayoffResult {
  return {
    totalDebt: 0,
    minimumsTotal: 0,
    feasible: false,
    shortfall: 0,
    avalanche: NOT_DONE,
    snowball: NOT_DONE,
    interestSaved: null,
    series: [],
  };
}
