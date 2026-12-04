import { describe, expect, it } from "vitest";

import { estimateSavingsTax, grossUpForSavingsTax, savingsTax } from "./savings-tax.js";

describe("savingsTax", () => {
  it("base 0: tax 0 and null average rate", () => {
    expect(savingsTax(0)).toEqual({ tax: 0, averageRatePct: null });
  });

  it("applies the savings scale bracket by bracket", () => {
    const { tax, averageRatePct } = savingsTax(10000);
    expect(tax).toBeCloseTo(6000 * 0.19 + 4000 * 0.21, 9);
    expect(averageRatePct).toBeCloseTo((tax / 10000) * 100, 9);
  });
});

describe("estimateSavingsTax", () => {
  it("does not tax a loss or a zero gain", () => {
    for (const gain of [-1000, 0]) {
      const est = estimateSavingsTax(gain);
      expect(est.tax).toBe(0);
      expect(est.base).toBe(0);
      expect(est.effectiveRate).toBeNull();
      expect(est.net).toBe(gain);
    }
  });

  it("applies the first bracket at 19%", () => {
    const est = estimateSavingsTax(1000);
    expect(est.tax).toBeCloseTo(190, 10);
    expect(est.effectiveRate).toBeCloseTo(19, 10);
    expect(est.marginal).toBe(19);
    expect(est.net).toBeCloseTo(810, 10);
  });

  it("exact edge of the first bracket (€6,000)", () => {
    expect(estimateSavingsTax(6000).tax).toBeCloseTo(1140, 10);
  });

  it("exact edge of the second bracket (€50,000)", () => {
    // 6,000 at 19% + 44,000 at 21%.
    expect(estimateSavingsTax(50000).tax).toBeCloseTo(1140 + 9240, 10);
  });

  it("exact edge of the third bracket (€200,000)", () => {
    // … + 150,000 at 23%.
    expect(estimateSavingsTax(200000).tax).toBeCloseTo(1140 + 9240 + 34500, 10);
  });

  it("exact edge of the fourth bracket (€300,000)", () => {
    // … + 100,000 at 27%.
    expect(estimateSavingsTax(300000).tax).toBeCloseTo(1140 + 9240 + 34500 + 27000, 10);
  });

  it("the top bracket has a 30% marginal rate", () => {
    const est = estimateSavingsTax(400000);
    expect(est.marginal).toBe(30);
    expect(est.tax).toBeCloseTo(1140 + 9240 + 34500 + 27000 + 30000, 10);
  });

  it("a non-finite gain does not produce a made-up number", () => {
    const est = estimateSavingsTax(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(est.tax)).toBe(true);
    expect(est.effectiveRate).toBeNull();
  });
});

describe("grossUpForSavingsTax", () => {
  it("without gains in the withdrawal there is no tax: gross = net, bit for bit", () => {
    expect(grossUpForSavingsTax(24000, 0)).toBe(24000);
    expect(grossUpForSavingsTax(0.1 + 0.2, 0)).toBe(0.1 + 0.2);
  });

  it("a zero or negative need withdraws nothing", () => {
    expect(grossUpForSavingsTax(0, 50)).toBe(0);
    expect(grossUpForSavingsTax(-100, 50)).toBe(0);
  });

  it("all-gain withdrawal at the first bracket edge: €6,000 gross pays €1,140 and nets €4,860", () => {
    // 6,000 × 19% = 1,140 → net 4,860, so a net need of 4,860 is a gross 6,000.
    expect(grossUpForSavingsTax(4860, 100)).toBeCloseTo(6000, 9);
  });

  it("half-gain withdrawal at the same edge: €12,000 gross realises €6,000 of gain", () => {
    // Gain 12,000 × 50% = 6,000 → tax 1,140 → net 10,860.
    expect(grossUpForSavingsTax(10860, 50)).toBeCloseTo(12000, 9);
  });

  it("crosses into the 21% bracket", () => {
    // All gain. Up to 6,000 of gain the net is 4,860; each extra gross euro nets 0.79.
    // Gross = 6,000 + (20,000 − 4,860) / 0.79 = 25,164.556962…
    const gross = grossUpForSavingsTax(20000, 100);
    expect(gross).toBeCloseTo(6000 + 15140 / 0.79, 6);
    expect(gross - estimateSavingsTax(gross).tax).toBeCloseTo(20000, 6);
  });

  it("clamps the gain share like other percentages: above 100 or +Infinity is 100, NaN or below 0 is untaxed", () => {
    expect(grossUpForSavingsTax(4860, 150)).toBeCloseTo(6000, 9);
    expect(grossUpForSavingsTax(4860, Number.POSITIVE_INFINITY)).toBeCloseTo(6000, 9);
    expect(grossUpForSavingsTax(4860, Number.NaN)).toBe(4860);
    expect(grossUpForSavingsTax(4860, -5)).toBe(4860);
  });

  it("reaches the top 30% bracket", () => {
    // Net at the 300,000 edge: 300,000 − 71,880 = 228,120; above it each gross euro nets 0.70.
    const gross = grossUpForSavingsTax(228120 + 7000, 100);
    expect(gross).toBeCloseTo(310000, 6);
  });
});
