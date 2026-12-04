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
    expect(r.feeCostShare).toBeCloseTo(2_542.162787 / 15_981.326581, 9);
    // 16,288.95 − 13,439.16 and 16,288.95 − 15,981.33
    expect(r.highCostFees).toBeCloseTo(2_849.78, 2);
    expect(r.lowCostFees).toBeCloseTo(307.62, 2);
  });
});
