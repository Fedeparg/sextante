import { describe, expect, it } from "vitest";
import { todayUtc } from "../dates.js";
import {
  FISCAL_REVIEW_BY,
  FISCAL_YEAR,
  IRPF_SAVINGS_SCALE,
  IRPF_DEFAULT_REGIONAL_SCALE,
  IRPF_STATE_SCALE,
  IRPF_GENERAL_SCALE,
  GIFT_TAX_STATE_SCALE,
  WEALTH_TAX_STATE_SCALE,
  applyProgressiveBrackets,
  effectiveRate,
  marginalRate,
  type Bracket,
} from "./brackets.js";
import { itemAt } from "../arrays.js";

const SIMPLE: Bracket[] = [
  { upTo: 100, rate: 10 },
  { upTo: 200, rate: 20 },
  { upTo: null, rate: 30 },
];

describe("applyProgressiveBrackets", () => {
  it("base 0 → tax 0", () => {
    expect(applyProgressiveBrackets(0, SIMPLE)).toBe(0);
  });

  it("taxes only the first bracket", () => {
    expect(applyProgressiveBrackets(100, SIMPLE)).toBeCloseTo(10, 6);
  });

  it("splits the base across brackets (not all at the top rate)", () => {
    // 100×10% + 100×20% + 50×30% = 10 + 20 + 15 = 45
    expect(applyProgressiveBrackets(250, SIMPLE)).toBeCloseTo(45, 6);
  });

  it("treats negative input as 0", () => {
    expect(applyProgressiveBrackets(-50, SIMPLE)).toBe(0);
  });

  it("savings scale: €10,000 → 19%×6000 + 21%×4000", () => {
    expect(applyProgressiveBrackets(10000, IRPF_SAVINGS_SCALE)).toBeCloseTo(1140 + 840, 6);
  });
});

describe("marginalRate", () => {
  it("returns the rate of the bracket the base falls in", () => {
    expect(marginalRate(150, SIMPLE)).toBe(20);
    expect(marginalRate(5000, IRPF_GENERAL_SCALE)).toBe(19);
    expect(marginalRate(40000, IRPF_GENERAL_SCALE)).toBe(37);
  });
});

describe("effectiveRate", () => {
  it("base 0 → 0", () => {
    expect(effectiveRate(0, SIMPLE)).toBe(0);
  });

  it("is always less than or equal to the marginal rate", () => {
    expect(effectiveRate(250, SIMPLE)).toBeLessThan(marginalRate(250, SIMPLE));
  });
});

describe.each([
  ["IRPF_GENERAL_SCALE", IRPF_GENERAL_SCALE],
  ["IRPF_STATE_SCALE", IRPF_STATE_SCALE],
  ["IRPF_DEFAULT_REGIONAL_SCALE", IRPF_DEFAULT_REGIONAL_SCALE],
  ["IRPF_SAVINGS_SCALE", IRPF_SAVINGS_SCALE],
  ["WEALTH_TAX_STATE_SCALE", WEALTH_TAX_STATE_SCALE],
  ["GIFT_TAX_STATE_SCALE", GIFT_TAX_STATE_SCALE],
] as const)("bracket boundaries of %s", (_name, scale) => {
  const CENT = 0.01;
  // Expected cumulative tax at each upper boundary, summed bracket by bracket with the scale's rates.
  let lower = 0;
  let cumulative = 0;
  const limits = scale.flatMap((bracket, i) => {
    if (bracket.upTo === null) return [];
    cumulative += ((bracket.upTo - lower) * bracket.rate) / 100;
    lower = bracket.upTo;
    return [{ upTo: bracket.upTo, rate: bracket.rate, nextRate: itemAt(scale, i + 1).rate, tax: cumulative }];
  });

  it("the scale ends in an open-ended bracket and its boundaries are increasing", () => {
    expect(scale.at(-1)?.upTo).toBeNull();
    limits.forEach((l, i) => i > 0 && expect(l.upTo).toBeGreaterThan(itemAt(limits, i - 1).upTo));
  });

  it.each(limits)(
    "at $upTo the tax is the bracket's cumulative one and the boundary belongs to the lower bracket",
    (l) => {
      expect(applyProgressiveBrackets(l.upTo, scale)).toBeCloseTo(l.tax, 6);
      expect(marginalRate(l.upTo, scale)).toBe(l.rate);
    },
  );

  it.each(limits)("is continuous at $upTo: ±€0.01 moves the tax by only 0.01 × the bracket rate", (l) => {
    const below = applyProgressiveBrackets(l.upTo - CENT, scale);
    const above = applyProgressiveBrackets(l.upTo + CENT, scale);
    expect(l.tax - below).toBeCloseTo((CENT * l.rate) / 100, 6);
    expect(above - l.tax).toBeCloseTo((CENT * l.nextRate) / 100, 6);
    expect(marginalRate(l.upTo + CENT, scale)).toBe(l.nextRate);
  });

  it("the tax is monotonically increasing across every boundary", () => {
    const bases = limits.flatMap((l) => [l.upTo - CENT, l.upTo, l.upTo + CENT]);
    const taxes = bases.map((b) => applyProgressiveBrackets(b, scale));
    taxes.forEach((t, i) => i > 0 && expect(t).toBeGreaterThanOrEqual(itemAt(taxes, i - 1)));
  });
});

/**
 * Independent oracle for the wealth and gift tax scales: the cumulative "cuota íntegra" column
 * published with each scale in the law. The scale objects above are only checked against
 * themselves; these figures are typed from the consolidated BOE texts (BOE-A-1991-14392 art. 30,
 * BOE-A-1987-28141 art. 21.2, checked on 2026-12-03), not computed by the code. The official
 * column is rounded to cents (71,362.33 and 183,670.29 are a fraction of a cent below the exact
 * sums), so the comparison allows one cent.
 */
describe("state scales match the official cumulative tax column", () => {
  const withinOneCent = (base: number, scale: readonly Bracket[], official: number): void => {
    expect(Math.abs(applyProgressiveBrackets(base, scale) - official), `base ${base}`).toBeLessThanOrEqual(0.01);
  };

  // Ley 19/1991, art. 30.2 (Impuesto sobre el Patrimonio), top rate 3.5% since Ley 11/2020 (from 2021).
  it.each([
    [167129.45, 334.26],
    [334252.88, 835.63],
    [668499.75, 2506.86],
    [1336999.51, 8523.36],
    [2673999.01, 25904.35],
    [5347998.03, 71362.33],
    [10695996.06, 183670.29],
    // Above the last limit: 183,670.29 + 1,000,000 x 3.5% = 218,670.29.
    [11695996.06, 218670.29],
  ])("wealth tax on a base of %d is %d", (base, official) => {
    withinOneCent(base, WEALTH_TAX_STATE_SCALE, official);
  });

  // Ley 29/1987, art. 21.2 (Impuesto sobre Sucesiones y Donaciones).
  it.each([
    [7993.46, 611.5],
    [15980.91, 1290.43],
    [23968.36, 2037.26],
    [31955.81, 2851.98],
    [39943.26, 3734.59],
    [47930.72, 4685.1],
    [55918.17, 5703.5],
    [63905.62, 6789.79],
    [71893.07, 7943.98],
    [79880.52, 9166.06],
    [119757.67, 15606.22],
    [159634.83, 23063.25],
    [239389.13, 40011.04],
    [398777.54, 80655.08],
    [797555.08, 199291.4],
    // Above the last limit: 199,291.40 + 202,444.92 x 34% = 268,122.67.
    [1000000, 268122.67],
  ])("gift tax on a base of %d is %d", (base, official) => {
    withinOneCent(base, GIFT_TAX_STATE_SCALE, official);
  });
});

/**
 * The review date used to be asserted against the wall clock, which turned every unrelated PR red
 * on the day it passed. Now the test only checks what is date-free (the review date is a real day
 * of the year after `FISCAL_YEAR`, so bumping one without the other fails), and an overdue review
 * prints a GitHub Actions `::warning::` annotation: visible on every CI run, never blocking.
 */
describe("tax review reminder", () => {
  it("FISCAL_REVIEW_BY is a real date in the year after FISCAL_YEAR (warns in CI once it has passed)", () => {
    expect(FISCAL_REVIEW_BY).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${FISCAL_REVIEW_BY}T00:00:00Z`).toISOString().slice(0, 10)).toBe(FISCAL_REVIEW_BY);
    expect(Number(FISCAL_REVIEW_BY.slice(0, 4))).toBe(FISCAL_YEAR + 1);

    if (todayUtc() >= FISCAL_REVIEW_BY) {
      // Written to stderr directly: Vitest swallows `console.*` of passing tests, and a GitHub
      // Actions workflow command must start at column 0 of the log line.
      process.stderr.write(
        `::warning title=Tax figures overdue for review::Since ${FISCAL_REVIEW_BY} the ${FISCAL_YEAR} ` +
          "figures (scales, allowances, withholdings) must be reviewed: see FISCAL_REVIEW_BY in packages/core/src/fiscal/brackets.ts\n",
      );
    }
  });
});
