import { describe, expect, it } from "vitest";
import { computeWealthTax } from "./impuesto-patrimonio.js";

describe("computeWealthTax", () => {
  it("component defaults (golden)", () => {
    const r = computeWealthTax({
      totalWealth: 1500000,
      primaryResidenceValue: 300000,
      exemptMinimum: 700000,
      regionalRebate: 0,
    });
    expect(r.residenceExemption).toBe(300000);
    expect(r.taxableBase).toBe(500000);
    // 167129.45×0.2% + (334252.88−167129.45)×0.3% + (500000−334252.88)×0.5%
    expect(r.grossTax).toBeCloseTo(1664.36479, 5);
    expect(r.tax).toBeCloseTo(1664.36479, 5);
    expect(r.effectiveRate).toBeCloseTo(0.110957652, 6);
  });

  it("below the exempt minimum there is no tax", () => {
    const r = computeWealthTax({ totalWealth: 600000, primaryResidenceValue: 0 });
    expect(r.taxableBase).toBe(0);
    expect(r.tax).toBe(0);
  });

  it("applies the primary residence exemption (max. €300,000)", () => {
    const r = computeWealthTax({ totalWealth: 1000000, primaryResidenceValue: 400000 });
    expect(r.residenceExemption).toBe(300000);
    // 1,000,000 − 300,000 residence − 700,000 minimum = 0
    expect(r.taxableBase).toBe(0);
  });

  it("computes a progressive tax on the excess, from the official scale", () => {
    const r = computeWealthTax({ totalWealth: 1700000, primaryResidenceValue: 0 });
    // base 1,000,000 -> official cuota 2,506.86 up to 668,499.75 (Ley 19/1991, art. 30)
    // + (1,000,000 - 668,499.75) x 0.9% = 2,983.50 -> 5,490.36
    expect(r.taxableBase).toBe(1000000);
    expect(r.tax).toBeCloseTo(5490.36, 1);
  });

  it("the regional rebate takes its percentage off the tax", () => {
    // base 1,300,000 -> 2,506.86 + 631,500.25 x 0.9% = 8,190.37; a 50% rebate leaves 4,095.18.
    const half = computeWealthTax({ totalWealth: 2000000, primaryResidenceValue: 0, regionalRebate: 50 });
    const fullRebate = computeWealthTax({ totalWealth: 2000000, primaryResidenceValue: 0, regionalRebate: 100 });
    expect(half.grossTax).toBeCloseTo(8190.37, 1);
    expect(half.tax).toBeCloseTo(4095.18, 1);
    expect(fullRebate.tax).toBe(0);
  });
});
