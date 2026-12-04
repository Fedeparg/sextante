/**
 * Turns the static sample (`sample.ts`) into exactly what the API would serve the portfolio
 * components: positions, trades, last prices, FX rates, ECB reference rates and the daily history.
 * Pure and deterministic; no network. The derived figures come from the same core functions the
 * live portfolio and the API use (`reconstructHistory`, `toRealisedGainsPositions`, …).
 */

import { compareStrings } from "@sextante/core/compare";
import { addDays, daysBetween } from "@sextante/core/dates";
import type { ReferenceRatePoint, ReferenceRates } from "@sextante/core/fiscal/fx-reference";
import type { RealisedGainsPosition } from "@sextante/core/fiscal/realised-gains";
import { referenceRatesRequest, toRealisedGainsPositions } from "@sextante/core/fiscal/report-inputs";
import { reconstructHistory, type FxPoint, type PricePoint } from "@sextante/core/portfolio/history-reconstruction";
import type {
  AssetClass,
  HistoryPointDto,
  PortfolioHistoryDto,
  Position,
  PositionLot,
  PriceInfo,
} from "@sextante/core/portfolio/types";

import {
  DEMO_AS_OF,
  DEMO_FX_ANCHORS,
  DEMO_HOLDINGS,
  DEMO_SERIES_START,
  type DemoAnchor,
  type DemoHolding,
} from "./sample";

/** What the demo page renders, in the shapes of the API responses. */
export interface DemoPortfolio {
  /** The sample's "today" (`YYYY-MM-DD`). */
  asOf: string;
  positions: Position[];
  lots: PositionLot[];
  /** Last close per ticker, as `GET /api/prices` serves it. */
  prices: Record<string, PriceInfo>;
  /** USD per unit of each currency on `asOf`, as `GET /api/prices/fx` serves it. */
  rates: Record<string, number>;
  /** The tax report's inputs, as `fetchRealisedGainsData` assembles them. */
  realisedGains: {
    positions: RealisedGainsPosition[];
    assetClasses: Record<string, AssetClass | null>;
    rates: ReferenceRates;
  };
  /** The last `days` days in `display`, as `GET /api/portfolio/history` serves them. */
  history: (days: number, display: string) => PortfolioHistoryDto;
}

type DatedValue = { date: string; value: number };

/**
 * Relative size of the wiggle added between anchors, so the chart does not look like straight
 * lines. It is zero at each anchor, so trade prices and the last close are exact.
 */
const PRICE_WIGGLE = 0.025;
const FX_WIGGLE = 0.004;
/** Period of the wiggle, in days. */
const WIGGLE_PERIOD = 17;

/** Fixed time of day for the `createdAt`/`fetchedAt` instants (the sample has no real clock). */
const instant = (date: string) => `${date}T17:30:00.000Z`;

const isWeekday = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6;
};

const round = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/**
 * Weekday series through every anchor: linear between two anchors plus a sine wiggle that vanishes
 * at both ends of the segment. `phase` decorrelates the series from one another.
 */
function seriesThrough(anchors: readonly DemoAnchor[], wiggle: number, phase: number, decimals: number): DatedValue[] {
  const sorted = [...anchors].sort(([a], [b]) => compareStrings(a, b));
  const series: DatedValue[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [fromDate, fromValue] = sorted[i] ?? [DEMO_AS_OF, 0];
    const [toDate, toValue] = sorted[i + 1] ?? [DEMO_AS_OF, 0];
    const span = daysBetween(fromDate, toDate);
    // Each segment includes its start; the last one also includes its end.
    const last = i + 2 === sorted.length ? toDate : addDays(toDate, -1);
    for (let date = fromDate; date <= last; date = addDays(date, 1)) {
      if (!isWeekday(date)) continue;
      const f = span === 0 ? 0 : daysBetween(fromDate, date) / span;
      const base = fromValue + (toValue - fromValue) * f;
      const t = daysBetween(DEMO_SERIES_START, date);
      const offset = wiggle * Math.sin(Math.PI * f) * Math.sin((2 * Math.PI * t) / WIGGLE_PERIOD + phase);
      series.push({ date, value: round(base * (1 + offset), decimals) });
    }
  }
  return series;
}

/** Quantity and average price from the trades: weighted average cost, as the API's `aggregateLots`. */
function holdingFromTrades(holding: DemoHolding): { quantity: number; avgPrice: number } {
  let quantity = 0;
  let cost = 0;
  for (const trade of holding.trades) {
    if (trade.kind === "buy") {
      quantity += trade.quantity;
      cost += trade.quantity * trade.price;
    } else {
      const remaining = Math.max(quantity - trade.quantity, 0);
      cost = quantity > 0 ? (cost * remaining) / quantity : 0;
      quantity = remaining;
    }
  }
  return { quantity, avgPrice: quantity > 0 ? cost / quantity : 0 };
}

function priceSeries(holding: DemoHolding, index: number): DatedValue[] {
  const tradeAnchors = holding.trades.map((trade): DemoAnchor => [trade.tradedAt, trade.price]);
  return seriesThrough([...tradeAnchors, ...holding.anchors], PRICE_WIGGLE, index * 1.7, 2);
}

function lastPrice(holding: DemoHolding, series: readonly DatedValue[]): PriceInfo {
  const last = series.at(-1);
  const previous = series.at(-2);
  if (!last || last.date !== DEMO_AS_OF) throw new Error(`Demo series for ${holding.ticker} must end on ${DEMO_AS_OF}`);
  return {
    symbol: holding.ticker,
    close: last.value,
    currency: holding.currency,
    date: last.date,
    fetchedAt: instant(last.date),
    previousClose: previous?.value ?? null,
  };
}

/** ECB-style publications (units of `currency` per euro) from the USD-pivoted series. */
function referenceRates(currencies: readonly string[], fx: Readonly<Record<string, DatedValue[]>>): ReferenceRates {
  const eur = new Map((fx.EUR ?? []).map((point) => [point.date, point.value]));
  const rates: Record<string, ReferenceRatePoint[]> = {};
  for (const currency of currencies) {
    const series = currency === "USD" ? (fx.EUR ?? []).map(({ date }) => ({ date, value: 1 })) : (fx[currency] ?? []);
    rates[currency] = series.flatMap(({ date, value }) => {
      const usdPerEur = eur.get(date);
      return usdPerEur === undefined ? [] : [{ date, unitsPerEur: round(usdPerEur / value, 4) }];
    });
  }
  return rates;
}

export function buildDemoPortfolio(): DemoPortfolio {
  const positions: Position[] = DEMO_HOLDINGS.map((holding) => ({
    id: holding.id,
    ticker: holding.ticker,
    name: holding.name,
    ...holdingFromTrades(holding),
    broker: holding.broker,
    currency: holding.currency,
    isDerivative: false,
    assetClass: holding.assetClass,
    createdAt: instant(holding.trades[0]?.tradedAt ?? DEMO_AS_OF),
  }));
  const lots: PositionLot[] = DEMO_HOLDINGS.flatMap((holding) =>
    holding.trades.map((trade, index) => ({
      id: `${holding.id}-${index + 1}`,
      positionId: holding.id,
      ...trade,
      note: null,
      createdAt: instant(trade.tradedAt),
      // The demo has no fund transfers (traspasos).
      transferId: null,
      counterpartPositionId: null,
    })),
  );

  const closes = DEMO_HOLDINGS.map((holding, index) => priceSeries(holding, index));
  const prices = Object.fromEntries(
    DEMO_HOLDINGS.map((holding, index) => [holding.ticker, lastPrice(holding, closes[index] ?? [])]),
  );
  const pricePoints: Record<string, PricePoint[]> = Object.fromEntries(
    DEMO_HOLDINGS.map((holding, index) => [
      holding.ticker,
      (closes[index] ?? []).map(({ date, value }) => ({ date, close: value, currency: holding.currency })),
    ]),
  );

  const fx: Record<string, DatedValue[]> = Object.fromEntries(
    Object.entries(DEMO_FX_ANCHORS).map(([currency, anchors], index) => [
      currency,
      seriesThrough(anchors, FX_WIGGLE, index * 2.3, 6),
    ]),
  );
  const fxPoints: Record<string, FxPoint[]> = Object.fromEntries(
    Object.entries(fx).map(([currency, series]) => [
      currency,
      series.map(({ date, value }) => ({ date, rate: value })),
    ]),
  );
  const rates: Record<string, number> = { USD: 1 };
  for (const [currency, series] of Object.entries(fx)) {
    const last = series.at(-1);
    if (last) rates[currency] = last.value;
  }

  const gainsPositions = toRealisedGainsPositions(positions, lots);
  const needed = referenceRatesRequest(gainsPositions, []);

  const history = (days: number, display: string): PortfolioHistoryDto => {
    const reconstructed = reconstructHistory({
      positions: DEMO_HOLDINGS.map((holding) => ({
        ticker: holding.ticker,
        currency: holding.currency,
        isDerivative: false,
        lots: holding.trades,
      })),
      prices: pricePoints,
      fx: fxPoints,
      from: addDays(DEMO_AS_OF, -days),
      // Up to yesterday, like the API: today's point is the live valuation.
      to: addDays(DEMO_AS_OF, -1),
      display,
    });
    const points = reconstructed.map(({ date, aggregate }): HistoryPointDto => ({
      date,
      invested: aggregate.invested,
      marketValue: aggregate.marketValue,
      pnlAbs: aggregate.pnlAbs,
      pnlPct: aggregate.pnlPct,
      valuedPositions: aggregate.valued,
      totalPositions: aggregate.total,
      estimated: false,
    }));
    return { display, base: display, points };
  };

  return {
    asOf: DEMO_AS_OF,
    positions,
    lots,
    prices,
    rates,
    realisedGains: {
      positions: gainsPositions,
      assetClasses: Object.fromEntries(positions.map((p) => [p.id, p.assetClass])),
      rates: needed ? referenceRates(needed.currencies, fx) : {},
    },
    history,
  };
}
