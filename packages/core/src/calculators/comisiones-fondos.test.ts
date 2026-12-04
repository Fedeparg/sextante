import { describe, expect, it } from "vitest";

import { computeFundCost } from "./comisiones-fondos.js";

describe("computeFundCost", () => {
  it("compounds a lump sum at the gross return minus each TER (hand-derived)", () => {
    // The projection engine nets the fee arithmetically: net = gross − TER, compounded yearly.
    //   high-fee fund: 10,000 × (1 + 0.05 − 0.020)^10 = 10,000 × 1.030^10 = 13,439.16
    //   low-cost fund: 10,000 × (1 + 0.05 − 0.002)^10 = 10,000 × 1.048^10 = 15,981.33
    //   no fees:       10,000 × 1.050^10                                   = 16,288.95
    //   euros lost to the extra fees: 15,981.33 − 13,439.16 = 2,542.16 (15.9 % of 15,981.33)
    const r = computeFundCost({
      initial: 10_000,
      monthlyContribution: 0,
      grossReturn: 5,
      years: 10,
      highTer: 2,
      lowTer: 0.2,
    });

    expect(r.totalContributed).toBe(10_000);
    expect(r.highCostFinal).toBeCloseTo(13_439.16, 2);
    expect(r.lowCostFinal).toBeCloseTo(15_981.33, 2);
    expect(r.noFeesFinal).toBeCloseTo(16_288.95, 2);
    expect(r.feeCost).toBeCloseTo(2_542.16, 2);
    // Base-100 percentage, like every percentage in the calculators: 2,542.16 / 15,981.33 = 15.907 %.
    expect(r.feeCostShare).toBeCloseTo((2_542.162787 / 15_981.326581) * 100, 7);
    // 16,288.95 − 13,439.16 and 16,288.95 − 15,981.33
    expect(r.highCostFees).toBeCloseTo(2_849.78, 2);
    expect(r.lowCostFees).toBeCloseTo(307.62, 2);
  });

  it("adds monthly contributions as an annuity at each fund's net rate", () => {
    // Net annual rate 7 − 1.5 = 5.5 %; equivalent monthly rate i = 1.055^(1/12) − 1 ≈ 0.4472 %.
    // Future value of 200 €/month for n = 15 × 12 = 180 months, paid at the end of each month:
    //   FV = 200 × ((1 + i)^180 − 1) / i, plus the 1,000 € lump sum × 1.055^15.
    const i = Math.pow(1.055, 1 / 12) - 1;
    const expectedHigh = 1_000 * Math.pow(1.055, 15) + 200 * ((Math.pow(1 + i, 180) - 1) / i);

    const r = computeFundCost({
      initial: 1_000,
      monthlyContribution: 200,
      grossReturn: 7,
      years: 15,
      highTer: 1.5,
      lowTer: 0.2,
    });

    expect(r.totalContributed).toBe(1_000 + 200 * 180);
    expect(r.highCostFinal).toBeCloseTo(expectedHigh, 6);
    expect(r.lowCostFinal).toBeGreaterThan(r.highCostFinal);
  });

  it("charges the custody fee on the low-cost option only", () => {
    // Low-cost net rate 5 − 0.2 − 0.2 = 4.6 %: 10,000 × 1.046^10 = 15,678.95; the high-fee side is
    // unchanged at 13,439.16, so the gap shrinks to 15,678.95 − 13,439.16 = 2,239.78.
    const r = computeFundCost({
      initial: 10_000,
      monthlyContribution: 0,
      grossReturn: 5,
      years: 10,
      highTer: 2,
      lowTer: 0.2,
      custodyFee: 0.2,
    });

    expect(r.lowCostFinal).toBeCloseTo(15_678.95, 2);
    expect(r.highCostFinal).toBeCloseTo(13_439.16, 2);
    expect(r.feeCost).toBeCloseTo(2_239.78, 2);
  });

  it("returns a yearly series whose last gap is the headline fee cost", () => {
    const r = computeFundCost({
      initial: 10_000,
      monthlyContribution: 100,
      grossReturn: 6,
      years: 5,
      highTer: 1.8,
      lowTer: 0.2,
    });

    expect(r.series.map((p) => p.year)).toEqual([0, 1, 2, 3, 4, 5]);
    // Year 0 is the lump sum on day one, before any return or fee.
    expect(r.series[0]).toEqual({
      year: 0,
      contributed: 10_000,
      highCost: 10_000,
      lowCost: 10_000,
      noFees: 10_000,
      gap: 0,
    });
    const last = r.series.at(-1);
    expect(last?.highCost).toBe(r.highCostFinal);
    expect(last?.lowCost).toBe(r.lowCostFinal);
    expect(last?.noFees).toBe(r.noFeesFinal);
    expect(last?.gap).toBe(r.feeCost);
    expect(last?.contributed).toBe(r.totalContributed);
  });

  describe("edge cases", () => {
    it("with zero years nothing has grown: every value is the lump sum and nothing is lost", () => {
      const r = computeFundCost({
        initial: 5_000,
        monthlyContribution: 300,
        grossReturn: 7,
        years: 0,
        highTer: 2,
        lowTer: 0.2,
      });
      expect([r.highCostFinal, r.lowCostFinal, r.noFeesFinal]).toEqual([5_000, 5_000, 5_000]);
      expect(r.feeCost).toBe(0);
      expect(r.series).toHaveLength(1);
    });

    it("with zero return and zero fees every option is the plain sum of contributions", () => {
      const r = computeFundCost({
        initial: 0,
        monthlyContribution: 100,
        grossReturn: 0,
        years: 10,
        highTer: 0,
        lowTer: 0,
      });
      // 100 × 120 months
      expect([r.highCostFinal, r.lowCostFinal, r.noFeesFinal]).toEqual([12_000, 12_000, 12_000]);
      expect(r.feeCost).toBe(0);
      expect(r.feeCostShare).toBe(0);
    });

    it("with nothing invested the share lost is 0, not NaN", () => {
      const r = computeFundCost({
        initial: 0,
        monthlyContribution: 0,
        grossReturn: 5,
        years: 10,
        highTer: 2,
        lowTer: 0.2,
      });
      expect(r.feeCostShare).toBe(0);
      expect(r.feeCost).toBe(0);
    });

    it("equal TERs cost nothing extra", () => {
      const r = computeFundCost({
        initial: 10_000,
        monthlyContribution: 100,
        grossReturn: 6,
        years: 20,
        highTer: 0.5,
        lowTer: 0.5,
      });
      expect(r.feeCost).toBe(0);
    });
  });
});
