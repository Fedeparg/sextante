import { describe, expect, it } from "vitest";

import { LOCALES } from "@/i18n/types";

import { getFormatters, type Formatters } from "./format";

/**
 * Each unsigned formatter with a value that rounds to zero at its precision, and a negative that
 * does not. "Rounds to zero" must print exactly like 0 (no "-0,00 €", "-0 %"); the real negative
 * must keep its minus sign.
 */
const CASES: readonly {
  name: string;
  format: (f: Formatters, n: number) => string;
  tiny: number;
  negative: number;
}[] = [
  { name: "formatEUR", format: (f, n) => f.formatEUR(n), tiny: -0.4, negative: -2 },
  { name: "formatEURCents", format: (f, n) => f.formatEURCents(n), tiny: -0.004, negative: -1.5 },
  { name: "formatNumber", format: (f, n) => f.formatNumber(n), tiny: -0.4, negative: -3 },
  { name: "formatQuantity", format: (f, n) => f.formatQuantity(n), tiny: -0.0000004, negative: -0.5 },
  { name: "formatMultiplier", format: (f, n) => f.formatMultiplier(n), tiny: -0.00004, negative: -1.25 },
  { name: "formatCompactEUR", format: (f, n) => f.formatCompactEUR(n), tiny: -0.04, negative: -1_200_000 },
  {
    name: "formatCompactCurrency (USD)",
    format: (f, n) => f.formatCompactCurrency(n, "USD"),
    tiny: -0.04,
    negative: -1_200_000,
  },
  {
    name: "formatCompactCurrency (unknown code)",
    format: (f, n) => f.formatCompactCurrency(n, "EURO"),
    tiny: -0.04,
    negative: -1_200_000,
  },
  { name: "formatPercent", format: (f, n) => f.formatPercent(n), tiny: -0.004, negative: -0.4 },
  {
    name: "formatPercent (2 decimals)",
    format: (f, n) => f.formatPercent(n, { minDecimals: 2 }),
    tiny: -0.004,
    negative: -0.4,
  },
  { name: "formatCurrency (EUR)", format: (f, n) => f.formatCurrency(n, "EUR"), tiny: -0.004, negative: -1.5 },
  { name: "formatCurrency (USD)", format: (f, n) => f.formatCurrency(n, "USD"), tiny: -0.004, negative: -1.5 },
  { name: "formatCurrency (JPY)", format: (f, n) => f.formatCurrency(n, "JPY"), tiny: -0.4, negative: -15 },
  {
    name: "formatCurrency (unknown code)",
    format: (f, n) => f.formatCurrency(n, "EURO"),
    tiny: -0.004,
    negative: -1.5,
  },
];

describe.each(LOCALES)("negative zero (%s)", (locale) => {
  const f = getFormatters(locale);

  it.each(CASES)("$name prints a value rounding to zero like 0", ({ format, tiny }) => {
    expect(format(f, tiny)).toBe(format(f, 0));
    expect(format(f, -0)).toBe(format(f, 0));
    expect(format(f, tiny)).not.toMatch(/[-−]/);
  });

  it.each(CASES)("$name keeps the minus sign of a real negative", ({ format, negative }) => {
    expect(format(f, negative)).toMatch(/[-−]/);
  });
});

describe("negative zero: unchanged output for ordinary values", () => {
  it("formats the usual figures as before in es and en", () => {
    const es = getFormatters("es");
    const en = getFormatters("en");
    // Spanish uses a no-break space before "€" and "%".
    expect(es.formatEURCents(1234.5)).toBe("1234,50 €");
    expect(es.formatEURCents(-1234.5)).toBe("-1234,50 €");
    expect(en.formatEURCents(-1234.5)).toBe("-€1,234.50");
    expect(es.formatPercent(-12.5)).toBe("-12,5 %");
    expect(en.formatPercent(12.5)).toBe("12.5%");
    expect(es.formatCurrency(-3, "USD")).toBe("-3,00 US$");
    expect(en.formatCurrency(-3, "USD")).toBe("-US$3.00");
  });
});
