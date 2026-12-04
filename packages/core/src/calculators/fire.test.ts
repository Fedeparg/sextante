import { describe, expect, it } from "vitest";
import { computeFire } from "./fire.js";
import { defined } from "../assert.js";

const base = {
  annualExpenses: 24000,
  currentSavings: 20000,
  savings: 800,
  annualReturn: 5,
  withdrawalRate: 4,
};

describe("computeFire", () => {
  it("applies the 4% rule (FIRE number = 25x annual expenses)", () => {
    const r = computeFire(base);
    expect(r.fireNumber).toBe(600000);
  });

  it("uses a different withdrawal rate when given", () => {
    const r = computeFire({ ...base, withdrawalRate: 3 });
    expect(r.fireNumber).toBeCloseTo(24000 / 0.03, 6);
  });

  it("avoids dividing by zero: a 0 withdrawal rate falls back to the default 4%", () => {
    const r = computeFire({ ...base, withdrawalRate: 0 });
    expect(Number.isFinite(r.fireNumber)).toBe(true);
    expect(r.fireNumber).toBe(600000);
  });

  it("detects that you are already independent if wealth exceeds the target", () => {
    const r = computeFire({ ...base, currentSavings: 700000 });
    expect(r.yearsToFire).toBe(0);
  });

  it("computes years to FIRE and wealth reaches the target at that point", () => {
    const r = computeFire(base);
    expect(r.yearsToFire).not.toBeNull();
    expect(r.yearsToFire).toBeGreaterThan(0);

    const reached = r.series.find((p) => p.year >= Math.ceil(defined(r.yearsToFire, "years to FIRE")));
    expect(reached?.value).toBeGreaterThanOrEqual(r.fireNumber);
  });

  it("returns null if it is not reached within the 60-year horizon", () => {
    const r = computeFire({
      annualExpenses: 1_000_000,
      currentSavings: 0,
      savings: 1,
      annualReturn: 0,
      withdrawalRate: 4,
    });
    expect(r.yearsToFire).toBeNull();
    expect(r.series.length).toBeLessThanOrEqual(61);
  });

  it("golden: with the component defaults it takes 27 years", () => {
    const r = computeFire({ ...base, frequency: "monthly", savingsGrowth: 0 });
    expect(r.fireNumber).toBe(600000);
    expect(r.yearsToFire).toBe(27);
  });

  it("keeps the target constant across the series", () => {
    const r = computeFire(base);
    for (const point of r.series) {
      expect(point.target).toBe(r.fireNumber);
    }
  });
});

describe("computeFire — retirement plan (other income and tax)", () => {
  // Constant wealth (no savings, 0% return) isolates the target: FIRE is the first year it covers it.
  const flat = { savings: 0, frequency: "annual", annualReturn: 0, withdrawalRate: 4 } as const;

  it("a pension at 67 lowers the target as it gets closer, so FIRE comes in year 2", () => {
    // Age 64, spending 24,000, pension 1,000 × 14 from 67 (see fire-plan.test.ts for the recursion):
    // T(0) = 290,342.4, T(1) = 277,440, T(2) = 264,000, T(3+) = 250,000. Wealth 270,000 covers T(2).
    const r = computeFire({
      ...flat,
      annualExpenses: 24000,
      currentSavings: 270000,
      currentAge: 64,
      statePensionMonthly: 1000,
      statePensionAge: 67,
    });
    expect(r.yearsToFire).toBe(2);
    expect(r.fireNumber).toBeCloseTo(264000, 9);
    expect(r.series.map((p) => p.target)).toEqual([
      expect.closeTo(290342.4, 9),
      expect.closeTo(277440, 9),
      expect.closeTo(264000, 9),
      expect.closeTo(250000, 9),
      expect.closeTo(250000, 9),
      expect.closeTo(250000, 9),
    ]);
  });

  it("without the pension the same wealth never gets there", () => {
    const r = computeFire({ ...flat, annualExpenses: 24000, currentSavings: 270000, currentAge: 64 });
    expect(r.yearsToFire).toBeNull();
  });

  it("when not reached, the FIRE number is the target for retiring today", () => {
    const r = computeFire({
      ...flat,
      annualExpenses: 24000,
      currentSavings: 0,
      currentAge: 64,
      statePensionMonthly: 1000,
      statePensionAge: 67,
    });
    expect(r.yearsToFire).toBeNull();
    expect(r.fireNumber).toBeCloseTo(290342.4, 9);
  });

  it("part-time income until 60 lowers today's target to 300,000 × (1 + 0.96^10)", () => {
    // Age 50: part-time 12,000 a year covers half the spending in years 1-10, then 600,000 is needed.
    // T(0) = 12,000 × (1 − 0.96^10) / 0.04 + 0.96^10 × 600,000 = 300,000 × (1 + 0.96^10) ≈ 499,449.9.
    const r = computeFire({
      ...flat,
      annualExpenses: 24000,
      currentSavings: 500000,
      currentAge: 50,
      partTimeMonthly: 1000,
      partTimeUntilAge: 60,
    });
    expect(r.yearsToFire).toBe(0);
    expect(r.fireNumber).toBeCloseTo(300000 * (1 + 0.96 ** 10), 6);
  });

  it("the savings-base tax raises the target to the gross withdrawal / rate", () => {
    // Net 4,860 all gain → gross 6,000 (first bracket edge) → 6,000 / 0.04 = 150,000.
    const r = computeFire({ ...flat, annualExpenses: 4860, currentSavings: 0, withdrawalGainShare: 100 });
    expect(r.fireNumber).toBeCloseTo(150000, 6);
  });

  it("a pension already in payment and larger than the spending means you are already free", () => {
    const r = computeFire({
      ...flat,
      annualExpenses: 24000,
      currentSavings: 0,
      currentAge: 70,
      statePensionMonthly: 2000,
      statePensionAge: 67,
    });
    expect(r.fireNumber).toBe(0);
    expect(r.yearsToFire).toBe(0);
  });
});
