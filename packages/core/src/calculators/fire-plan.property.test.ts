import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { FIRE_SEARCH_MAX_YEARS } from "./fire.js";
import { retirementPlan, retirementTargets, type RetirementPlanInput } from "./fire-plan.js";

const spending = fc.double({ min: 0, max: 200_000, noNaN: true });
const rate = fc.double({ min: 0.5, max: 15, noNaN: true });
const plan: fc.Arbitrary<RetirementPlanInput> = fc.record(
  {
    currentAge: fc.integer({ min: 18, max: 90 }),
    statePensionMonthly: fc.double({ min: 0, max: 4000, noNaN: true }),
    statePensionAge: fc.integer({ min: 50, max: 75 }),
    partTimeMonthly: fc.double({ min: 0, max: 3000, noNaN: true }),
    partTimeUntilAge: fc.integer({ min: 30, max: 80 }),
    withdrawalGainShare: fc.double({ min: 0, max: 100, noNaN: true }),
  },
  { requiredKeys: [] },
);
const extra = fc.double({ min: 0, max: 3000, noNaN: true });

const targets = (s: number, p: RetirementPlanInput, w: number) =>
  retirementTargets(retirementPlan(s, p), w, FIRE_SEARCH_MAX_YEARS);
const nowhereAbove = (a: Float64Array, b: Float64Array) => a.every((x, t) => x <= (b[t] ?? NaN) * (1 + 1e-12) + 1e-9);

describe("retirement plan — properties", () => {
  it("withdrawals are finite, never negative and never above the grossed-up spending", () => {
    fc.assert(
      fc.property(spending, plan, fc.integer({ min: 1, max: 120 }), (s, p, year) => {
        const withdrawal = retirementPlan(s, p).withdrawalAt(year);
        const ceiling = retirementPlan(s, { withdrawalGainShare: p.withdrawalGainShare }).withdrawalAt(year);
        return Number.isFinite(withdrawal) && withdrawal >= 0 && withdrawal <= ceiling;
      }),
      PROPERTY_PARAMS,
    );
  });

  it("targets are finite and never negative", () => {
    fc.assert(
      fc.property(spending, plan, rate, (s, p, w) => targets(s, p, w).every((x) => Number.isFinite(x) && x >= 0)),
      PROPERTY_PARAMS,
    );
  });

  it("more pension or part-time income never raises the target of any year", () => {
    fc.assert(
      fc.property(spending, plan, rate, extra, extra, (s, p, w, pension, partTime) => {
        const more = {
          ...p,
          statePensionMonthly: (p.statePensionMonthly ?? 0) + pension,
          partTimeMonthly: (p.partTimeMonthly ?? 0) + partTime,
        };
        // Adding an income that did not exist moves its default age into the plan: compare like with like.
        const base = { ...p, statePensionAge: more.statePensionAge, partTimeUntilAge: more.partTimeUntilAge };
        return nowhereAbove(targets(s, more, w), targets(s, base, w));
      }),
      PROPERTY_PARAMS,
    );
  });

  it("taxing withdrawals never lowers the target of any year", () => {
    fc.assert(
      fc.property(spending, plan, rate, fc.double({ min: 0, max: 100, noNaN: true }), (s, p, w, gainShare) => {
        const untaxed = { ...p, withdrawalGainShare: 0 };
        return nowhereAbove(targets(s, untaxed, w), targets(s, { ...p, withdrawalGainShare: gainShare }, w));
      }),
      PROPERTY_PARAMS,
    );
  });

  it("without other income or tax every target is the classic spending / rate, bit for bit", () => {
    fc.assert(
      fc.property(spending, rate, fc.integer({ min: 0, max: 100 }), (s, w, age) =>
        targets(s, { currentAge: age }, w).every((x) => x === s / (w / 100)),
      ),
      PROPERTY_PARAMS,
    );
  });
});
