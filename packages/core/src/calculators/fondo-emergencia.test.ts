import { describe, expect, it } from "vitest";

import { computeEmergencyFund, type EmergencyFundInput } from "./fondo-emergencia.js";

const BASE: EmergencyFundInput = { monthlyExpenses: 1_500, currentSavings: 0, monthlySaving: 0 };

describe("computeEmergencyFund", () => {
  describe("recommended months by situation", () => {
    // Rule: 3 months for an employee or 6 for the self-employed, +3 if the income is variable,
    // +1 per dependant up to +3. The range is therefore 3 to 12 months.
    it.each([
      // employment, stability, dependants → base + variable + dependants = months
      ["employee", "stable", 0, { base: 3, variableIncome: 0, dependants: 0 }, 3],
      ["employee", "variable", 0, { base: 3, variableIncome: 3, dependants: 0 }, 6],
      ["employee", "stable", 2, { base: 3, variableIncome: 0, dependants: 2 }, 5],
      ["self-employed", "stable", 0, { base: 6, variableIncome: 0, dependants: 0 }, 6],
      ["self-employed", "variable", 2, { base: 6, variableIncome: 3, dependants: 2 }, 11],
      // Dependants add at most 3 months: 6 + 3 + 3 = 12, the ceiling.
      ["self-employed", "variable", 5, { base: 6, variableIncome: 3, dependants: 3 }, 12],
    ] as const)("%s, %s income, %i dependants", (employment, incomeStability, dependants, breakdown, months) => {
      const r = computeEmergencyFund({ ...BASE, employment, incomeStability, dependants });
      expect(r.breakdown).toEqual(breakdown);
      expect(r.recommendedMonths).toBe(months);
    });

    it("defaults to an employee with a stable income and no dependants", () => {
      expect(computeEmergencyFund(BASE).recommendedMonths).toBe(3);
    });
  });

  describe("target and time to reach it", () => {
    it("works out the target, the gap and the months of saving to close it (hand-derived)", () => {
      // Employee, stable, no dependants → 3 months × 1,500 = 4,500 target.
      // Saved 1,000 → gap 3,500; covers 1,000 / 1,500 = 0.667 months; progress 1,000 / 4,500 = 22.2 %.
      // At 300 a month: 3,500 / 300 = 11.67 → 12 whole months (month 11 leaves 200 still missing).
      const r = computeEmergencyFund({ monthlyExpenses: 1_500, currentSavings: 1_000, monthlySaving: 300 });

      expect(r.targetAmount).toBe(4_500);
      expect(r.gap).toBe(3_500);
      expect(r.coveredMonths).toBeCloseTo(1_000 / 1_500, 12);
      // progress is a base-100 percentage: 1,000 / 4,500 = 22.2 %.
      expect(r.progress).toBeCloseTo((1_000 / 4_500) * 100, 10);
      expect(r.monthsToTarget).toBe(12);
    });

    it("a gap that divides exactly takes exactly that many months", () => {
      // Self-employed → 6 × 1,000 = 6,000; saved 3,000 → gap 3,000; 3,000 / 300 = 10 months, not 11.
      const r = computeEmergencyFund({
        monthlyExpenses: 1_000,
        employment: "self-employed",
        currentSavings: 3_000,
        monthlySaving: 300,
      });
      expect(r.gap).toBe(3_000);
      expect(r.monthsToTarget).toBe(10);
    });

    it("floating-point noise in the gap does not add a month", () => {
      // 3 × 0.1 = 0.30000000000000004 in binary; 0.3 / 0.1 must still be 3 months.
      const r = computeEmergencyFund({ monthlyExpenses: 0.1, currentSavings: 0, monthlySaving: 0.1 });
      expect(r.monthsToTarget).toBe(3);
    });
  });

  describe("edge cases", () => {
    it("already at or above the target: no gap, full progress, zero months", () => {
      const r = computeEmergencyFund({ monthlyExpenses: 1_500, currentSavings: 6_000, monthlySaving: 0 });
      expect(r.gap).toBe(0);
      expect(r.progress).toBe(100);
      expect(r.monthsToTarget).toBe(0);
      expect(r.coveredMonths).toBe(4);
    });

    it("a gap with nothing saved each month is never closed", () => {
      const r = computeEmergencyFund({ monthlyExpenses: 1_500, currentSavings: 1_000, monthlySaving: 0 });
      expect(r.monthsToTarget).toBeNull();
    });

    it("with no expenses there is nothing to cover: a 0 target and no months of coverage", () => {
      const r = computeEmergencyFund({ monthlyExpenses: 0, currentSavings: 500, monthlySaving: 100 });
      expect(r.targetAmount).toBe(0);
      expect(r.gap).toBe(0);
      expect(r.progress).toBe(100);
      expect(r.coveredMonths).toBeNull();
      expect(r.monthsToTarget).toBe(0);
    });

    it("negative inputs count as zero", () => {
      const r = computeEmergencyFund({
        monthlyExpenses: 1_000,
        dependants: -2,
        currentSavings: -500,
        monthlySaving: -100,
      });
      expect(r.breakdown.dependants).toBe(0);
      expect(r.gap).toBe(3_000);
      expect(r.monthsToTarget).toBeNull();
    });
  });
});
