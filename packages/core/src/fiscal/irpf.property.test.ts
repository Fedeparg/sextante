import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SUMMED_GENERAL_SCALE, summedScaleTax } from "../test-support/irpf-summed-scale.js";
import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { PERSONAL_MINIMUM, marginalRate } from "./brackets.js";
import { estimateNetSalary, generalIncomeTax, generalMarginalRate, type NetSalaryInput } from "./irpf.js";
import { REGION_CODES, type RegionCode } from "./regions.js";

/** A common-regime (régimen común) region, or none (fallback scale). */
const region: fc.Arbitrary<RegionCode | undefined> = fc.option(fc.constantFrom(...REGION_CODES), {
  nil: undefined,
});

const base = fc.double({ min: 0, max: 500_000, noNaN: true });

const circumstances = fc.record({
  grossAnnual: fc.double({ min: 0, max: 400_000, noNaN: true }),
  payments: fc.constantFrom(12, 14),
  age: fc.integer({ min: 18, max: 90 }),
  contractType: fc.constantFrom("indefinido" as const, "temporal" as const),
  children: fc.integer({ min: 0, max: 5 }),
  ascendants: fc.integer({ min: 0, max: 2 }),
  jointReturn: fc.boolean(),
  region,
});

describe("IRPF — properties", () => {
  it("the tax never drops as the base rises, in every region", () => {
    fc.assert(
      fc.property(base, fc.double({ min: 0, max: 50_000, noNaN: true }), region, (b, extra, r) => {
        const options = { region: r };
        return generalIncomeTax(b + extra, undefined, options) >= generalIncomeTax(b, undefined, options) - 1e-9;
      }),
      PROPERTY_PARAMS,
    );
  });

  it("the tax never exceeds the base and is never negative", () => {
    fc.assert(
      fc.property(base, region, (b, r) => {
        const tax = generalIncomeTax(b, undefined, { region: r });
        return tax >= 0 && tax <= b;
      }),
      PROPERTY_PARAMS,
    );
  });

  it("the marginal rate is between 0 and 100%", () => {
    fc.assert(
      fc.property(base, region, (b, r) => {
        const rate = generalMarginalRate(b, r);
        return rate >= 0 && rate <= 100;
      }),
      PROPERTY_PARAMS,
    );
  });

  it("the net never exceeds the gross and the figures are finite", () => {
    fc.assert(
      fc.property(circumstances, (input) => {
        const r = estimateNetSalary(input satisfies NetSalaryInput);
        return (
          r.netAnnual <= r.grossAnnual &&
          r.incomeTax >= 0 &&
          r.socialSecurity >= 0 &&
          [r.netAnnual, r.netPerPayment, r.withholdingRate, r.totalDeductionRate].every(Number.isFinite)
        );
      }),
      PROPERTY_PARAMS,
    );
  });

  it("earning more gross never leaves less net", () => {
    fc.assert(
      fc.property(circumstances, fc.double({ min: 1, max: 20_000, noNaN: true }), (input, raise) => {
        const before = estimateNetSalary(input).netAnnual;
        const after = estimateNetSalary({ ...input, grossAnnual: input.grossAnnual + raise }).netAnnual;
        return after >= before - 1e-6;
      }),
      PROPERTY_PARAMS,
    );
  });
});

describe("IRPF with no region — same result as the summed general scale", () => {
  /** An amount in cents from 0 to `maxEuros`, uniform in euros (`fc.double` crowds near 0). */
  const euros = (maxEuros: number): fc.Arbitrary<number> =>
    fc.integer({ min: 0, max: maxEuros * 100 }).map((c) => c / 100);

  /** Bases up to €10M: uniform ones, so most land in the 47% bracket, plus doubles for the extremes. */
  const anyBase = fc.oneof(euros(1e7), fc.double({ min: 0, max: 1e7, noNaN: true }));

  const anyMinimum = fc.oneof(euros(100_000), fc.double({ min: 0, max: 100_000, noNaN: true }));

  it("for bases up to €10M it matches within €1e-9 plus float rounding, whatever the regional minimum", () => {
    fc.assert(
      fc.property(
        anyBase,
        anyMinimum,
        // With no region a regional minimum must be ignored: the oracle only sees the state one.
        fc.option(euros(100_000), { nil: undefined }),
        (b, minimum, regionalMinimum) => {
          // Above €300,000, 47% = 24.5 + 22.5 is two products instead of one: a couple of ulps of the tax.
          const expected = summedScaleTax(b, minimum);
          const difference = Math.abs(generalIncomeTax(b, minimum, { regionalMinimum }) - expected);
          return difference <= 1e-9 + 4 * Number.EPSILON * expected;
        },
      ),
      PROPERTY_PARAMS,
    );
  });

  it("for amounts in cents up to €300,000 it is exactly equal", () => {
    // Up to the top cut every combined rate is twice the state one, and doubling is exact.
    fc.assert(
      fc.property(
        euros(300_000),
        euros(300_000),
        (b, minimum) => generalIncomeTax(b, minimum) === summedScaleTax(b, minimum),
      ),
      PROPERTY_PARAMS,
    );
  });

  it("the marginal rate is exactly the summed scale's", () => {
    fc.assert(
      fc.property(anyBase, (b) => {
        return generalMarginalRate(b) === marginalRate(b, SUMMED_GENERAL_SCALE);
      }),
      PROPERTY_PARAMS,
    );
  });

  const CUTS = SUMMED_GENERAL_SCALE.flatMap((bracket) => (bracket.upTo === null ? [] : [bracket.upTo]));

  it.each(CUTS)("at the €%d cut and ±€0.01 the tax and the marginal rate match", (cut) => {
    for (const b of [cut - 0.01, cut, cut + 0.01]) {
      expect(generalIncomeTax(b)).toBe(summedScaleTax(b, PERSONAL_MINIMUM));
      expect(generalMarginalRate(b)).toBe(marginalRate(b, SUMMED_GENERAL_SCALE));
    }
  });
});
