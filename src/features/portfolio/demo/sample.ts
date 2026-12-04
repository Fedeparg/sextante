/**
 * The public demo's sample portfolio: a fictitious Spanish investor with ETFs, an index fund and
 * Spanish and US shares across three brokers, in EUR and USD. Static and deterministic on purpose:
 * the demo makes no API calls, so every figure on the page is derived from this file by the same
 * core functions the real portfolio uses (see `build.ts`).
 *
 * Prices and rates are illustrative, not market data. Each price series passes through every trade
 * price on its date (`build.ts` adds the trades as anchors), so the history, the averages and the
 * tax report agree with each other. Every date is a weekday.
 */

import type { AssetClass, PositionLotKind } from "@sextante/core/portfolio/types";

/** The sample's "today": prices, rates and the history stop here, whatever the real date. */
export const DEMO_AS_OF = "2026-11-27";

/** First day of the exchange-rate series (before the first trade). */
export const DEMO_SERIES_START = "2021-01-04";

/** A dated value: a close or a rate (USD per unit). */
export type DemoAnchor = readonly [date: string, value: number];

export interface DemoTrade {
  kind: PositionLotKind;
  quantity: number;
  price: number;
  fees: number;
  tradedAt: string;
}

export interface DemoHolding {
  id: string;
  ticker: string;
  name: string;
  broker: string;
  currency: string;
  assetClass: AssetClass;
  trades: readonly DemoTrade[];
  /** Closes between trades (the trades are anchors too); the last one is on `DEMO_AS_OF`. */
  anchors: readonly DemoAnchor[];
}

const buy = (tradedAt: string, quantity: number, price: number, fees: number): DemoTrade => ({
  kind: "buy",
  quantity,
  price,
  fees,
  tradedAt,
});
const sell = (tradedAt: string, quantity: number, price: number, fees: number): DemoTrade => ({
  kind: "sell",
  quantity,
  price,
  fees,
  tradedAt,
});

export const DEMO_HOLDINGS: readonly DemoHolding[] = [
  {
    id: "demo-vwce",
    ticker: "VWCE.DE",
    name: "Vanguard FTSE All-World UCITS ETF (Acc)",
    broker: "Trade Republic",
    currency: "EUR",
    assetClass: "fund",
    trades: [
      buy("2021-03-15", 40, 95, 1),
      buy("2022-06-15", 30, 92.5, 1),
      buy("2023-09-15", 30, 100.2, 1),
      buy("2024-09-16", 20, 118.4, 1),
    ],
    anchors: [
      ["2021-12-31", 106.8],
      ["2022-10-12", 88.9],
      ["2024-12-31", 125.6],
      ["2025-04-08", 108.3],
      [DEMO_AS_OF, 142.3],
    ],
  },
  {
    id: "demo-amundi-world",
    ticker: "LU0996182563",
    name: "Amundi Index MSCI World AE-C",
    broker: "MyInvestor",
    currency: "EUR",
    assetClass: "fund",
    trades: [buy("2022-02-10", 50, 238.4, 0), buy("2024-02-12", 30, 296.1, 0)],
    anchors: [
      ["2022-10-12", 212.5],
      ["2024-12-31", 340.2],
      ["2025-04-08", 300.4],
      [DEMO_AS_OF, 362.75],
    ],
  },
  {
    // The hand-checked FIFO sale (see the demo page test): 250 shares sold on 2025-06-20.
    id: "demo-iberdrola",
    ticker: "IBE.MC",
    name: "Iberdrola",
    broker: "MyInvestor",
    currency: "EUR",
    assetClass: "stock",
    trades: [buy("2021-05-10", 200, 11.2, 5), buy("2022-11-14", 150, 10.4, 3), sell("2025-06-20", 250, 16.8, 6)],
    anchors: [
      ["2023-10-04", 9.95],
      ["2024-12-31", 13.35],
      [DEMO_AS_OF, 19.1],
    ],
  },
  {
    // Bought and sold in full: a closed position, and a sale in a second tax year (2024).
    id: "demo-inditex",
    ticker: "ITX.MC",
    name: "Inditex",
    broker: "MyInvestor",
    currency: "EUR",
    assetClass: "stock",
    trades: [buy("2022-03-08", 60, 21.5, 3), sell("2024-05-15", 60, 44.8, 3)],
    anchors: [
      ["2023-06-14", 33.6],
      [DEMO_AS_OF, 52.4],
    ],
  },
  {
    id: "demo-apple",
    ticker: "AAPL",
    name: "Apple",
    broker: "Interactive Brokers",
    currency: "USD",
    assetClass: "stock",
    trades: [buy("2021-08-10", 15, 146, 1), buy("2023-03-10", 10, 150.5, 1), sell("2025-02-14", 8, 244.6, 1)],
    anchors: [
      ["2022-06-16", 130.1],
      ["2024-12-31", 250.4],
      ["2025-04-08", 172.4],
      [DEMO_AS_OF, 277.55],
    ],
  },
  {
    id: "demo-microsoft",
    ticker: "MSFT",
    name: "Microsoft",
    broker: "Interactive Brokers",
    currency: "USD",
    assetClass: "stock",
    trades: [buy("2022-01-20", 8, 301, 1), buy("2024-04-15", 4, 413.6, 1)],
    anchors: [
      ["2022-11-03", 214.3],
      ["2024-12-31", 421.5],
      ["2025-04-08", 354.6],
      [DEMO_AS_OF, 485.2],
    ],
  },
  {
    id: "demo-sp500",
    ticker: "SXR8.DE",
    name: "iShares Core S&P 500 UCITS ETF (Acc)",
    broker: "Trade Republic",
    currency: "EUR",
    assetClass: "fund",
    trades: [buy("2023-01-16", 10, 370.2, 1), buy("2024-01-15", 10, 440.6, 1), buy("2025-01-15", 5, 574.3, 1)],
    anchors: [
      ["2025-04-08", 470.1],
      [DEMO_AS_OF, 610.45],
    ],
  },
];

/** USD per unit of each currency the display selector offers (USD is the pivot: always 1). */
export const DEMO_FX_ANCHORS: Readonly<Record<string, readonly DemoAnchor[]>> = {
  EUR: [
    [DEMO_SERIES_START, 1.225],
    ["2021-12-31", 1.137],
    ["2022-09-28", 0.958],
    ["2023-07-14", 1.123],
    ["2024-10-01", 1.113],
    ["2025-01-13", 1.024],
    ["2025-06-30", 1.172],
    [DEMO_AS_OF, 1.158],
  ],
  GBP: [
    [DEMO_SERIES_START, 1.365],
    ["2022-09-28", 1.072],
    ["2024-07-15", 1.297],
    [DEMO_AS_OF, 1.318],
  ],
  JPY: [
    [DEMO_SERIES_START, 0.0097],
    ["2022-10-21", 0.00664],
    ["2024-07-10", 0.0062],
    [DEMO_AS_OF, 0.00648],
  ],
  CHF: [
    [DEMO_SERIES_START, 1.13],
    ["2022-10-21", 1],
    ["2024-12-31", 1.103],
    [DEMO_AS_OF, 1.245],
  ],
  CAD: [
    [DEMO_SERIES_START, 0.785],
    ["2022-10-13", 0.722],
    [DEMO_AS_OF, 0.716],
  ],
  AUD: [
    [DEMO_SERIES_START, 0.77],
    ["2022-10-13", 0.623],
    [DEMO_AS_OF, 0.652],
  ],
  CNY: [
    [DEMO_SERIES_START, 0.154],
    ["2022-10-31", 0.1366],
    [DEMO_AS_OF, 0.1405],
  ],
  HKD: [
    [DEMO_SERIES_START, 0.129],
    [DEMO_AS_OF, 0.1285],
  ],
  SGD: [
    [DEMO_SERIES_START, 0.756],
    ["2022-10-13", 0.697],
    [DEMO_AS_OF, 0.772],
  ],
};
