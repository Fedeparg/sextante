import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { computeFire, fireTargets } from "./fire.js";
import type { RetirementPlanInput } from "./fire-plan.js";
import {
  classicTargetSuccessRate,
  simulateFire,
  withdrawalSensitivity,
  type MonteCarloInput,
} from "./fire-montecarlo.js";
import { firstItem } from "../arrays.js";

// Each simulation takes milliseconds: fewer cases and fewer paths than in the other properties.
const PARAMS = { ...PROPERTY_PARAMS, numRuns: 40 };
const OPTIONS = { paths: 200 };

const input = fc.record({
  annualExpenses: fc.double({ min: 0, max: 200_000, noNaN: true }),
  currentSavings: fc.double({ min: 0, max: 5e6, noNaN: true }),
  monthlySavings: fc.double({ min: 0, max: 10_000, noNaN: true }),
  annualReturn: fc.double({ min: -5, max: 15, noNaN: true }),
  volatility: fc.double({ min: 0, max: 60, noNaN: true }),
  withdrawalRate: fc.double({ min: 1, max: 10, noNaN: true }),
  retirementYears: fc.integer({ min: 0, max: 60 }),
}) satisfies fc.Arbitrary<MonteCarloInput>;

/** Same input, with a lognormal model or a historical one with any stock/bond mix. */
const anyModel: fc.Arbitrary<MonteCarloInput> = fc
  .tuple(input, fc.option(fc.double({ min: 0, max: 100, noNaN: true }), { nil: undefined }))
  .map(([i, stockShare]) => (stockShare === undefined ? i : { ...i, returnModel: { kind: "historical", stockShare } }));

/** Other income and tax, each field optional. */
const plan: fc.Arbitrary<RetirementPlanInput> = fc.record(
  {
    currentAge: fc.integer({ min: 18, max: 80 }),
    statePensionMonthly: fc.double({ min: 0, max: 4000, noNaN: true }),
    statePensionAge: fc.integer({ min: 50, max: 75 }),
    partTimeMonthly: fc.double({ min: 0, max: 3000, noNaN: true }),
    partTimeUntilAge: fc.integer({ min: 30, max: 80 }),
    withdrawalGainShare: fc.double({ min: 0, max: 100, noNaN: true }),
  },
  { requiredKeys: [] },
);
const guardrail = fc.record(
  {
    guardrailCut: fc.double({ min: 0, max: 100, noNaN: true }),
    guardrailDrawdown: fc.double({ min: 0, max: 100, noNaN: true }),
  },
  { requiredKeys: [] },
);
/** Any model with any plan and guardrail. */
const anyPlan: fc.Arbitrary<MonteCarloInput> = fc
  .tuple(anyModel, plan, guardrail)
  .map(([i, p, g]) => ({ ...i, ...p, ...g }));

/** Target for retiring today, as the simulator computes it. */
const targetToday = (i: MonteCarloInput) => firstItem(fireTargets(i.annualExpenses, i.withdrawalRate, i));

describe("simulateFire — properties", () => {
  it("without volatility it matches the FIRE calculator at annual frequency", () => {
    fc.assert(
      fc.property(input, (i) => {
        const result = simulateFire({ ...i, volatility: 0 }, OPTIONS);
        const fire = computeFire({
          annualExpenses: i.annualExpenses,
          currentSavings: i.currentSavings,
          savings: i.monthlySavings * 12,
          frequency: "annual",
          annualReturn: i.annualReturn,
          withdrawalRate: i.withdrawalRate,
        });
        return result.fireNumber === fire.fireNumber && result.deterministicYearsToFire === fire.yearsToFire;
      }),
      PARAMS,
    );
  });

  it("rates are in [0, 1] and success never exceeds reaching FIRE", () => {
    fc.assert(
      fc.property(anyPlan, (i) => {
        const r = simulateFire(i, OPTIONS);
        const inUnit = (x: number) => x >= 0 && x <= 1;
        const survivalOk = Number.isNaN(r.survivalRate) ? r.reachRate === 0 : inUnit(r.survivalRate);
        return inUnit(r.successRate) && inUnit(r.reachRate) && r.successRate <= r.reachRate && survivalOk;
      }),
      PARAMS,
    );
  });

  it("percentiles are ordered, finite and non-negative in every year", () => {
    fc.assert(
      fc.property(anyPlan, (i) => {
        const r = simulateFire(i, OPTIONS);
        return r.series.every(
          (p) =>
            [p.p10, p.p25, p.p50, p.p75, p.p90, p.deterministic].every((v) => Number.isFinite(v) && v >= 0) &&
            p.p10 <= p.p25 &&
            p.p25 <= p.p50 &&
            p.p50 <= p.p75 &&
            p.p75 <= p.p90,
        );
      }),
      PARAMS,
    );
  });

  it("years to FIRE are ordered by percentile", () => {
    fc.assert(
      fc.property(anyPlan, (i) => {
        const { p10, p50, p90 } = simulateFire(i, OPTIONS).yearsToFire;
        const order = (a: number | null, b: number | null) => (a === null ? b === null : b === null || a <= b);
        return order(p10, p50) && order(p50, p90);
      }),
      PARAMS,
    );
  });

  it("more retirement years never raise the probability of success", () => {
    fc.assert(
      fc.property(anyModel, fc.integer({ min: 1, max: 20 }), (i, extra) => {
        const shorter = simulateFire({ ...i, retirementYears: Math.min(40, i.retirementYears) }, OPTIONS);
        const longer = simulateFire({ ...i, retirementYears: Math.min(40, i.retirementYears) + extra }, OPTIONS);
        return longer.successRate <= shorter.successRate;
      }),
      PARAMS,
    );
  });

  it("the sensitivity table is the simulation of each rate on its own", () => {
    fc.assert(
      fc.property(anyPlan, fc.double({ min: 1, max: 10, noNaN: true }), (i, rate) => {
        const row = firstItem(withdrawalSensitivity(i, [rate], OPTIONS));
        return row.successRate === simulateFire({ ...i, withdrawalRate: rate }, OPTIONS).successRate;
      }),
      PARAMS,
    );
  });

  it("every row of a multi-rate table matches its own simulation exactly", () => {
    // The table replays each drawn life for every rate: no state may leak between rows.
    fc.assert(
      fc.property(
        anyPlan,
        fc.array(fc.double({ min: 0.5, max: 12, noNaN: true }), { minLength: 2, maxLength: 6 }),
        (i, rates) => {
          const rows = withdrawalSensitivity(i, rates, OPTIONS);
          return rows.every((row, k) => {
            const alone = simulateFire({ ...i, withdrawalRate: rates[k] ?? NaN }, OPTIONS);
            return (
              row.rate === rates[k] && row.fireNumber === alone.fireNumber && row.successRate === alone.successRate
            );
          });
        },
      ),
      PARAMS,
    );
  });

  it("with any plan and no volatility it matches the FIRE calculator at annual frequency", () => {
    fc.assert(
      fc.property(input, plan, (i, p) => {
        const result = simulateFire({ ...i, ...p, volatility: 0 }, OPTIONS);
        const fire = computeFire({
          ...p,
          annualExpenses: i.annualExpenses,
          currentSavings: i.currentSavings,
          savings: i.monthlySavings * 12,
          frequency: "annual",
          annualReturn: i.annualReturn,
          withdrawalRate: i.withdrawalRate,
        });
        return result.fireNumber === fire.fireNumber && result.deterministicYearsToFire === fire.yearsToFire;
      }),
      PARAMS,
    );
  });

  it("without volatility and a return of at least w / (1 − w), a reached plan never runs out", () => {
    // The target is the present value of the withdrawals at that rate (see fire-plan.ts).
    const sustainable = fc.tuple(input, plan, fc.double({ min: 0.5, max: 5, noNaN: true })).map(([i, p, margin]) => {
      const w = i.withdrawalRate / 100;
      return { ...i, ...p, volatility: 0, annualReturn: (w / (1 - w)) * 100 + margin };
    });
    fc.assert(
      fc.property(sustainable, (i) => {
        const r = simulateFire(i, OPTIONS);
        return r.reachRate === 0 || r.survivalRate === 1;
      }),
      PARAMS,
    );
  });

  it("starting retired with the same wealth, more income never lowers the probability of success", () => {
    // Both lives retire in year 0 (extra income only lowers the target) and withdraw less every year.
    fc.assert(
      fc.property(anyModel, plan, fc.double({ min: 0, max: 3000, noNaN: true }), (i, p, pension) => {
        const base = { ...i, ...p, statePensionAge: p.statePensionAge ?? 67 };
        const start = { ...base, currentSavings: targetToday(base) };
        const more = { ...start, statePensionMonthly: (p.statePensionMonthly ?? 0) + pension };
        return simulateFire(more, OPTIONS).successRate >= simulateFire(start, OPTIONS).successRate;
      }),
      PARAMS,
    );
  });

  it("starting retired with the same wealth, taxing withdrawals never raises the probability of success", () => {
    fc.assert(
      fc.property(anyModel, plan, fc.double({ min: 0, max: 100, noNaN: true }), (i, p, gainShare) => {
        const taxed = { ...i, ...p, withdrawalGainShare: gainShare };
        const start = targetToday(taxed);
        const untaxed = { ...taxed, withdrawalGainShare: 0, currentSavings: start };
        return (
          simulateFire({ ...taxed, currentSavings: start }, OPTIONS).successRate <=
          simulateFire(untaxed, OPTIONS).successRate
        );
      }),
      PARAMS,
    );
  });

  it("a spending guardrail never lowers the probability of success", () => {
    // It does not move retirement and never withdraws more, so every life ends at least as well.
    // Half the cases start retired, where the withdrawals decide the outcome; whole percentages keep
    // the cut from shrinking to floating-point dust.
    const active = fc.record({
      guardrailCut: fc.integer({ min: 1, max: 100 }),
      guardrailDrawdown: fc.integer({ min: 0, max: 60 }),
    });
    fc.assert(
      fc.property(anyModel, plan, active, fc.boolean(), (i, p, g, retired) => {
        const plain = { ...i, ...p };
        const fixed = retired ? { ...plain, currentSavings: targetToday(plain) } : plain;
        return simulateFire({ ...fixed, ...g }, OPTIONS).successRate >= simulateFire(fixed, OPTIONS).successRate;
      }),
      PARAMS,
    );
  });

  it("without other income or tax, retiring at the classic target is the headline success rate", () => {
    fc.assert(
      fc.property(anyModel, guardrail, (i, g) => {
        const input = { ...i, ...g };
        return classicTargetSuccessRate(input, OPTIONS) === simulateFire(input, OPTIONS).successRate;
      }),
      PARAMS,
    );
  });
});
