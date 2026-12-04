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
});
