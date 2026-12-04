import { describe, expect, it } from "vitest";

import { SUPPORTED_CURRENCIES } from "@sextante/core/contracts";
import { addDays } from "@sextante/core/dates";
import { referenceRateOn } from "@sextante/core/fiscal/fx-reference";
import { buildRealisedGainsReport } from "@sextante/core/fiscal/realised-gains";
import { aggregatePortfolio } from "@sextante/core/portfolio/aggregate";

import { buildDemoPortfolio } from "./build";

const demo = buildDemoPortfolio();
const byTicker = (ticker: string) => {
  const position = demo.positions.find((p) => p.ticker === ticker);
  if (!position) throw new Error(`No demo position ${ticker}`);
  return position;
};

describe("buildDemoPortfolio", () => {
  it("is deterministic: two builds give the same data", () => {
    const again = buildDemoPortfolio();
    expect(again.positions).toEqual(demo.positions);
    expect(again.prices).toEqual(demo.prices);
    expect(again.history(365, "EUR")).toEqual(demo.history(365, "EUR"));
  });

  it("derives each position's quantity and average price from its lots (weighted average, like the API)", () => {
    // Iberdrola: buys 200 @ 11.20 and 150 @ 10.40, then sells 250. The weighted average of the
    // buys is (2,240 + 1,560) / 350 = 10.857142…; a sale does not change it.
    const iberdrola = byTicker("IBE.MC");
    expect(iberdrola.quantity).toBe(100);
    expect(iberdrola.avgPrice).toBeCloseTo(3800 / 350, 10);

    for (const position of demo.positions) {
      const lots = demo.lots.filter((lot) => lot.positionId === position.id);
      const net = lots.reduce((sum, lot) => sum + (lot.kind === "buy" ? lot.quantity : -lot.quantity), 0);
      expect(position.quantity).toBeCloseTo(net, 10);
    }
  });

  it("prices every position at the as-of date, with the previous session's close", () => {
    for (const position of demo.positions) {
      const price = demo.prices[position.ticker];
      expect(price?.date).toBe(demo.asOf);
      expect(price?.currency).toBe(position.currency);
      expect(price?.close).toBeGreaterThan(0);
      expect(price?.previousClose).toBeGreaterThan(0);
    }
  });

  it("has an exchange rate for every currency the display selector offers", () => {
    for (const currency of SUPPORTED_CURRENCIES) expect(demo.rates[currency]).toBeGreaterThan(0);
  });

  it("has an ECB reference rate within the allowed gap of every foreign-currency trade", () => {
    for (const position of demo.realisedGains.positions) {
      for (const lot of position.lots) {
        expect(referenceRateOn(demo.realisedGains.rates, position.currency, lot.tradedAt)).not.toBeNull();
      }
    }
  });

  it("has sales in more than one tax year, so the report's year selector has a choice", () => {
    const report = buildRealisedGainsReport(demo.realisedGains.positions, demo.realisedGains.rates);
    expect(report.years.map((year) => year.year).sort()).toEqual([2024, 2025]);
  });

  it("serves a daily history up to the day before the as-of date, with no gaps", () => {
    const history = demo.history(365, "EUR");
    expect(history.display).toBe("EUR");
    expect(history.points).toHaveLength(365);
    expect(history.points.at(-1)?.date).toBe(addDays(demo.asOf, -1));
    for (const point of history.points) {
      expect(point.valuedPositions).toBe(point.totalPositions);
      expect(Number.isFinite(point.marketValue)).toBe(true);
    }
  });

  it("re-expresses the history in the requested currency with each day's rate", () => {
    const eur = demo.history(30, "EUR").points.at(-1);
    const usd = demo.history(30, "USD").points.at(-1);
    expect(eur && usd).toBeTruthy();
    // Close to today's EUR→USD rate (the history is one day older than `rates`).
    const ratio = (usd?.marketValue ?? 0) / (eur?.marketValue ?? 1);
    expect(ratio).toBeCloseTo((demo.rates.EUR ?? 0) / (demo.rates.USD ?? 1), 2);
  });

  it("values the portfolio with the same core aggregation the live portfolio uses", () => {
    const agg = aggregatePortfolio({
      positions: demo.positions,
      prices: demo.prices,
      rates: demo.rates,
      display: "EUR",
    });
    expect(agg.valued).toBe(demo.positions.length);
    expect(agg.marketValue).toBeGreaterThan(agg.invested);
  });
});
