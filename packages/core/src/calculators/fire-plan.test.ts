import { describe, expect, it } from "vitest";

import { DEFAULT_CURRENT_AGE, retirementPlan, retirementTargets, STATE_PENSION_PAYMENTS } from "./fire-plan.js";

const SPENDING = 24000;

describe("retirementPlan — withdrawals", () => {
  it("without other income or tax every withdrawal is the spending, bit for bit, and it is steady from year 1", () => {
    const plan = retirementPlan(0.1 + 0.2, {});
    expect(plan.withdrawalAt(1)).toBe(0.1 + 0.2);
    expect(plan.withdrawalAt(37)).toBe(0.1 + 0.2);
    expect(plan.steadyYear).toBe(1);
  });

  it("the state pension is paid 14 times a year", () => {
    expect(STATE_PENSION_PAYMENTS).toBe(14);
  });

  it("subtracts each income in the years it is paid: part-time until 60, pension from 65", () => {
    // Age 50 today, so simulation year y is lived at age 49 + y.
    // Part-time 1,000 €/month × 12 = 12,000 while age < 60 → years 1-10.
    // Pension 1,000 €/month × 14 = 14,000 from age 65 → year 16 on.
    const plan = retirementPlan(SPENDING, {
      currentAge: 50,
      partTimeMonthly: 1000,
      partTimeUntilAge: 60,
      statePensionMonthly: 1000,
      statePensionAge: 65,
    });
    expect(plan.withdrawalAt(1)).toBe(12000); // age 50
    expect(plan.withdrawalAt(10)).toBe(12000); // age 59, last part-time year
    expect(plan.withdrawalAt(11)).toBe(24000); // age 60: part-time has ended
    expect(plan.withdrawalAt(15)).toBe(24000); // age 64
    expect(plan.withdrawalAt(16)).toBe(10000); // age 65: 24,000 − 14,000
    expect(plan.withdrawalAt(60)).toBe(10000);
    expect(plan.steadyYear).toBe(16);
  });

  it("a pension that started before today is already in force in year 1", () => {
    const plan = retirementPlan(SPENDING, { currentAge: 70, statePensionMonthly: 500, statePensionAge: 67 });
    expect(plan.withdrawalAt(1)).toBe(24000 - 7000);
    expect(plan.steadyYear).toBe(1);
  });

  it("a pension larger than the spending withdraws nothing, never a negative amount", () => {
    const plan = retirementPlan(SPENDING, { currentAge: 70, statePensionMonthly: 3000, statePensionAge: 67 });
    expect(plan.withdrawalAt(1)).toBe(0);
  });

  it("grosses each withdrawal up for the savings-base tax on its gain share", () => {
    // All-gain withdrawal at the first bracket edge: a net 4,860 is a gross 6,000 (6,000 × 19% = 1,140).
    const plan = retirementPlan(4860, { withdrawalGainShare: 100 });
    expect(plan.withdrawalAt(1)).toBeCloseTo(6000, 9);
  });

  it("taxes only what the portfolio pays, after the other incomes", () => {
    // The portfolio pays 24,000 − 12,000 part-time = 12,000 net, half of it gain.
    // A gross 12,000 realises 6,000 of gain → tax 1,140 → nets 10,860; the missing 1,140 falls in
    // the 21% bracket, where each gross euro nets 1 − 0.5 × 0.21: gross = 12,000 + 1,140 / 0.895.
    const plan = retirementPlan(SPENDING, {
      currentAge: 40,
      partTimeMonthly: 1000,
      partTimeUntilAge: 60,
      withdrawalGainShare: 50,
    });
    expect(plan.withdrawalAt(1)).toBeCloseTo(12000 + 1140 / (1 - 0.5 * 0.21), 9);
  });

  it("non-finite inputs fall back to safe values instead of breaking the plan", () => {
    const plan = retirementPlan(SPENDING, {
      currentAge: Number.NaN,
      statePensionMonthly: Number.POSITIVE_INFINITY,
      statePensionAge: Number.NaN,
      partTimeMonthly: Number.NaN,
      partTimeUntilAge: Number.POSITIVE_INFINITY,
      withdrawalGainShare: Number.NaN,
    });
    expect(plan.withdrawalAt(1)).toBe(SPENDING);
    expect(Number.isFinite(plan.steadyYear)).toBe(true);
  });

  it("part-time work lasts until the default pension age unless told otherwise", () => {
    // Barista FIRE bridges to the pension: with the default age 35, part-time is paid while younger than 67.
    const plan = retirementPlan(SPENDING, { partTimeMonthly: 1000 });
    expect(plan.withdrawalAt(67 - DEFAULT_CURRENT_AGE)).toBe(12000); // age 66
    expect(plan.withdrawalAt(67 - DEFAULT_CURRENT_AGE + 1)).toBe(24000); // age 67
  });

  it("defaults the current age", () => {
    // Pension at 67 with the default age: steady from the year lived at 67.
    const plan = retirementPlan(SPENDING, { statePensionMonthly: 1000, statePensionAge: 67 });
    expect(plan.steadyYear).toBe(67 - DEFAULT_CURRENT_AGE + 1);
  });
});

describe("retirementTargets", () => {
  it("without a plan the target is the classic spending / withdrawal rate every year, bit for bit", () => {
    const targets = retirementTargets(retirementPlan(SPENDING, {}), 4, 60);
    expect(targets).toHaveLength(61);
    for (const target of targets) expect(target).toBe(24000 / (4 / 100));
  });

  it("with the pension already in force the target is (spending − pension) / rate", () => {
    const plan = retirementPlan(SPENDING, { currentAge: 70, statePensionMonthly: 1000, statePensionAge: 67 });
    expect(retirementTargets(plan, 4, 3)[0]).toBeCloseTo(10000 / 0.04, 9);
  });

  it("adds the bridge years before the pension, discounting each year by (1 − rate)", () => {
    // Age 64, pension 14,000 a year from 67 → steady from year 4 (age 67).
    // T(3) = 10,000 / 0.04 = 250,000 (retire at the end of year 3, aged 66: pension from the first year)
    // T(2) = 24,000 + 0.96 × 250,000 = 264,000
    // T(1) = 24,000 + 0.96 × 264,000 = 277,440
    // T(0) = 24,000 + 0.96 × 277,440 = 290,342.4
    const plan = retirementPlan(SPENDING, { currentAge: 64, statePensionMonthly: 1000, statePensionAge: 67 });
    const targets = retirementTargets(plan, 4, 5);
    expect(targets[5]).toBeCloseTo(250000, 9);
    expect(targets[3]).toBeCloseTo(250000, 9);
    expect(targets[2]).toBeCloseTo(264000, 9);
    expect(targets[1]).toBeCloseTo(277440, 9);
    expect(targets[0]).toBeCloseTo(290342.4, 9);
  });

  it("a pension covering all the spending only leaves the bridge to fund", () => {
    // Pension 28,000 ≥ 24,000 from 67, age 64: T(3) = 0, T(2) = 24,000, T(1) = 24,000 + 0.96 × 24,000.
    const plan = retirementPlan(SPENDING, { currentAge: 64, statePensionMonthly: 2000, statePensionAge: 67 });
    const targets = retirementTargets(plan, 4, 3);
    expect(targets[3]).toBe(0);
    expect(targets[2]).toBeCloseTo(24000, 9);
    expect(targets[1]).toBeCloseTo(47040, 9);
    expect(targets[0]).toBeCloseTo(69158.4, 9);
  });

  it("a constant stream gives the same target as the classic rule (the recursion's fixed point)", () => {
    // Spending 24,000 and a part-time income that pays nothing extra: T = 24,000 / 0.04 in every year.
    const plan = retirementPlan(SPENDING, { currentAge: 30, partTimeMonthly: 0, partTimeUntilAge: 60 });
    for (const target of retirementTargets(plan, 4, 60)) expect(target).toBeCloseTo(600000, 6);
  });

  it("a rate of 100 % or more funds only the bridge years and never goes negative", () => {
    const plan = retirementPlan(SPENDING, { currentAge: 64, statePensionMonthly: 1000, statePensionAge: 67 });
    const targets = retirementTargets(plan, 150, 3);
    for (const target of targets) {
      expect(Number.isFinite(target)).toBe(true);
      expect(target).toBeGreaterThanOrEqual(0);
    }
  });
});
