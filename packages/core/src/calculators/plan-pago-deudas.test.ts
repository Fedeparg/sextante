import { describe, expect, it } from "vitest";

import { computeDebtPayoff, type Debt } from "./plan-pago-deudas.js";

// Debt A has the highest rate, debt B the smallest balance, so the two strategies pick different
// targets. Rates are nominal (TIN): 24 % → 2 % a month, 12 % → 1 % a month.
const A: Debt = { balance: 1_000, annualRate: 24, minPayment: 50 };
const B: Debt = { balance: 500, annualRate: 12, minPayment: 25 };

describe("computeDebtPayoff", () => {
  it("follows a hand-worked avalanche and snowball schedule month by month", () => {
    // Each month: accrue interest, pay every minimum, send the rest of the budget (200 − 75 = 125)
    // to the target. Avalanche targets A (24 %), snowball targets B (smallest balance).
    //
    // Avalanche                                  | Snowball
    // m1  A 1000×1.02 − 50 − 125 = 845.00        | A 1000×1.02 − 50 = 970.00
    //     B  500×1.01 − 25       = 480.00        | B  500×1.01 − 25 − 125 = 355.00
    //     total 1,325.00                         | total 1,325.00
    // m2  A  845×1.02 − 175      = 686.90        | A  970×1.02 − 50 = 939.40
    //     B  480×1.01 − 25       = 459.80        | B  355×1.01 − 150 = 208.55
    //     total 1,146.70                         | total 1,147.95
    // m3  A 686.90×1.02 − 175    = 525.638       | A 939.40×1.02 − 50 = 908.188
    //     B 459.80×1.01 − 25     = 439.398       | B 208.55×1.01 − 150 = 60.6355
    //     total 965.036                          | total 968.8235
    // m4  A 525.638×1.02 − 175   = 361.15076     | B 60.6355×1.01 = 61.241855 < 25 + 125: B is paid off
    //     B 439.398×1.01 − 25    = 418.79198     |   and the 88.758145 left over rolls to A the same month:
    //     total 779.94274                        | A 908.188×1.02 − 50 − 88.758145 = 787.593615
    const r = computeDebtPayoff({ debts: [A, B], monthlyBudget: 200 });

    expect(r.totalDebt).toBe(1_500);
    expect(r.minimumsTotal).toBe(75);
    expect(r.feasible).toBe(true);
    expect(r.shortfall).toBe(0);

    const firstMonths = r.series.slice(0, 5);
    expect(firstMonths.map((p) => p.month)).toEqual([0, 1, 2, 3, 4]);
    const expectedAvalanche = [1_500, 1_325, 1_146.7, 965.036, 779.94274];
    const expectedSnowball = [1_500, 1_325, 1_147.95, 968.8235, 787.593615];
    firstMonths.forEach((point, i) => {
      expect(point.avalanche).toBeCloseTo(expectedAvalanche[i] ?? Number.NaN, 6);
      expect(point.snowball).toBeCloseTo(expectedSnowball[i] ?? Number.NaN, 6);
    });

    expect(r.snowball.payoffOrder).toEqual([
      { debt: 1, month: 4 },
      { debt: 0, month: expect.any(Number) },
    ]);
    expect(r.avalanche.payoffOrder.map((e) => e.debt)).toEqual([0, 1]);
  });

  it("totals what each strategy paid and how much interest the avalanche saves", () => {
    const r = computeDebtPayoff({ debts: [A, B], monthlyBudget: 200 });

    for (const strategy of [r.avalanche, r.snowball]) {
      expect(strategy.monthsToDebtFree).toBeGreaterThan(0);
      // Everything paid is the balances plus the interest.
      expect(strategy.totalPaid).toBeCloseTo(1_500 + (strategy.totalInterest ?? Number.NaN), 6);
      expect(strategy.payoffOrder.at(-1)?.month).toBe(strategy.monthsToDebtFree);
    }
    expect(r.interestSaved).toBeCloseTo((r.snowball.totalInterest ?? 0) - (r.avalanche.totalInterest ?? 0), 9);
    expect(r.interestSaved).toBeGreaterThan(0);
    // The series runs until the later strategy is debt-free and ends at zero for both.
    expect(r.series).toHaveLength(Math.max(r.avalanche.monthsToDebtFree ?? 0, r.snowball.monthsToDebtFree ?? 0) + 1);
    expect(r.series.at(-1)).toMatchObject({ avalanche: 0, snowball: 0 });
  });

  it("at zero rates both strategies take the total over the budget, paying no interest", () => {
    // 1,500 / 150 = 10 months. Snowball: B gets 25 + 75 = 100 a month → paid in month 5; then A
    // (1,000 − 5 × 50 = 750) gets the whole 150 → 5 more months, month 10.
    const r = computeDebtPayoff({
      debts: [
        { balance: 1_000, annualRate: 0, minPayment: 50 },
        { balance: 500, annualRate: 0, minPayment: 25 },
      ],
      monthlyBudget: 150,
    });

    expect(r.snowball.monthsToDebtFree).toBe(10);
    expect(r.avalanche.monthsToDebtFree).toBe(10);
    expect(r.snowball.totalInterest).toBe(0);
    expect(r.snowball.payoffOrder).toEqual([
      { debt: 1, month: 5 },
      { debt: 0, month: 10 },
    ]);
    expect(r.interestSaved).toBe(0);
  });

  describe("budget limits", () => {
    it("a budget below the minimums is infeasible: it says by how much and computes no plan", () => {
      // Minimums 50 + 25 = 75; a 60 budget falls 15 short.
      const r = computeDebtPayoff({ debts: [A, B], monthlyBudget: 60 });

      expect(r.feasible).toBe(false);
      expect(r.shortfall).toBe(15);
      expect(r.avalanche.monthsToDebtFree).toBeNull();
      expect(r.snowball.monthsToDebtFree).toBeNull();
      expect(r.avalanche.payoffOrder).toEqual([]);
      expect(r.interestSaved).toBeNull();
      expect(r.series).toEqual([]);
    });

    it("a budget exactly equal to the minimums is feasible and rolls each freed minimum over", () => {
      // 0 % rates, minimums 100 + 100 = 200 = budget, so there is no extra at first.
      // B (300) is paid in month 3; A has 600 − 3 × 100 = 300 left and now gets all 200:
      // month 4 leaves 100, month 5 clears it.
      const r = computeDebtPayoff({
        debts: [
          { balance: 600, annualRate: 0, minPayment: 100 },
          { balance: 300, annualRate: 0, minPayment: 100 },
        ],
        monthlyBudget: 200,
      });

      expect(r.feasible).toBe(true);
      expect(r.shortfall).toBe(0);
      expect(r.snowball.payoffOrder).toEqual([
        { debt: 1, month: 3 },
        { debt: 0, month: 5 },
      ]);
      expect(r.avalanche.monthsToDebtFree).toBe(5);
      expect(r.snowball.totalPaid).toBe(900);
    });

    it("a budget that only covers the interest never clears the debt", () => {
      // 1,000 at 24 % accrues 20 a month; a 20 minimum and budget leave the balance where it was.
      const r = computeDebtPayoff({ debts: [{ balance: 1_000, annualRate: 24, minPayment: 20 }], monthlyBudget: 20 });

      expect(r.feasible).toBe(true);
      expect(r.avalanche.monthsToDebtFree).toBeNull();
      expect(r.avalanche.totalInterest).toBeNull();
      expect(r.snowball.totalPaid).toBeNull();
      expect(r.interestSaved).toBeNull();
      expect(r.series).toEqual([]);
    });
  });

  describe("edge cases", () => {
    it("a debt already at zero is left out: its minimum is not required and it is not in the order", () => {
      // Only B counts: 500 at 0 % with a 25 budget → 20 months.
      const r = computeDebtPayoff({
        debts: [
          { balance: 0, annualRate: 20, minPayment: 50 },
          { balance: 500, annualRate: 0, minPayment: 25 },
        ],
        monthlyBudget: 25,
      });

      expect(r.minimumsTotal).toBe(25);
      expect(r.feasible).toBe(true);
      expect(r.snowball.payoffOrder).toEqual([{ debt: 1, month: 20 }]);
      expect(r.avalanche.payoffOrder).toEqual([{ debt: 1, month: 20 }]);
    });

    it("with no debt at all you are already debt-free", () => {
      const r = computeDebtPayoff({ debts: [{ balance: 0, annualRate: 10, minPayment: 0 }], monthlyBudget: 0 });

      expect(r.totalDebt).toBe(0);
      expect(r.feasible).toBe(true);
      expect(r.avalanche).toEqual({ monthsToDebtFree: 0, totalInterest: 0, totalPaid: 0, payoffOrder: [] });
      expect(r.snowball.monthsToDebtFree).toBe(0);
      expect(r.interestSaved).toBe(0);
      expect(r.series).toEqual([{ month: 0, avalanche: 0, snowball: 0 }]);
    });

    it("a debt cleared by its own minimum is recorded in the month it ends", () => {
      // Avalanche targets A (12 %). B owes 20 with a 25 minimum, so month 1's minimum (capped at
      // the 20 owed) clears it although it is not the target; A gets 100 − 25 − 20 = 55 extra.
      const r = computeDebtPayoff({
        debts: [
          { balance: 1_000, annualRate: 12, minPayment: 25 },
          { balance: 20, annualRate: 0, minPayment: 25 },
        ],
        monthlyBudget: 100,
      });

      expect(r.avalanche.payoffOrder[0]).toEqual({ debt: 1, month: 1 });
      // A after month 1: 1,000 × 1.01 − 25 − 55 = 930; B is 0.
      expect(r.series[1]?.avalanche).toBeCloseTo(930, 9);
      expect(r.avalanche.payoffOrder.map((e) => e.debt)).toEqual([1, 0]);
    });
  });

  describe("minimums capped at what is owed", () => {
    it("a minimum larger than the debt only requires what is owed this month (reviewer's case)", () => {
      // The 40 € card at 22 % owes 40 × (1 + 0.22 / 12) = 40.7333 after month 1's interest, so its
      // 90 € minimum really asks for 40.73. Required: 40.7333 + 160 = 200.73 ≤ 220 → feasible.
      const r = computeDebtPayoff({
        debts: [
          { balance: 40, annualRate: 22, minPayment: 90 },
          { balance: 8_000, annualRate: 7, minPayment: 160 },
        ],
        monthlyBudget: 220,
      });

      expect(r.minimumsTotal).toBeCloseTo(40 * (1 + 0.22 / 12) + 160, 9);
      expect(r.feasible).toBe(true);
      expect(r.shortfall).toBe(0);
      expect(r.avalanche.payoffOrder[0]).toEqual({ debt: 0, month: 1 });
    });

    it("floating-point noise below half a cent does not make a budget infeasible", () => {
      // 0.1 + 0.2 = 0.30000000000000004 > 0.3 in binary; that is not a real shortfall.
      const r = computeDebtPayoff({
        debts: [
          { balance: 100, annualRate: 0, minPayment: 0.1 },
          { balance: 100, annualRate: 0, minPayment: 0.2 },
        ],
        monthlyBudget: 0.3,
      });

      expect(r.feasible).toBe(true);
      expect(r.shortfall).toBe(0);
    });
  });

  it("breaks ties as documented: avalanche by smaller balance, snowball by higher rate", () => {
    // A 1,500 @ 18 %, B 800 @ 18 %, C 800 @ 6 %; budget 250, minimums 45 + 30 + 20 = 95.
    // Month 1: interest A 22.50, B 12, C 4 → after minimums A 1,477.50, B 782, C 784; 155 left.
    // Avalanche: A and B tie on rate → smaller balance B gets it. Snowball: B and C tie on
    // balance → higher rate B gets it. Both leave B at 627 after month 1.
    // Then (independent simulation): avalanche B m5, A m11, C m14; snowball B m5, C m9, A m14.
    const r = computeDebtPayoff({
      debts: [
        { balance: 1_500, annualRate: 18, minPayment: 45 },
        { balance: 800, annualRate: 18, minPayment: 30 },
        { balance: 800, annualRate: 6, minPayment: 20 },
      ],
      monthlyBudget: 250,
    });

    expect(r.avalanche.payoffOrder).toEqual([
      { debt: 1, month: 5 },
      { debt: 0, month: 11 },
      { debt: 2, month: 14 },
    ]);
    expect(r.snowball.payoffOrder).toEqual([
      { debt: 1, month: 5 },
      { debt: 2, month: 9 },
      { debt: 0, month: 14 },
    ]);
    expect(r.avalanche.totalInterest).toBeCloseTo(255.558346, 5);
    expect(r.snowball.totalInterest).toBeCloseTo(296.137593, 5);
    expect(r.series[1]).toMatchObject({ avalanche: 1_477.5 + 627 + 784, snowball: 1_477.5 + 627 + 784 });
  });
});
