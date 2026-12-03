import { act, render, screen, waitFor } from "@testing-library/react";
import type { Position } from "@sextante/core/portfolio/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PortfolioDataProvider, { usePortfolioData } from "./PortfolioDataProvider";

const POSITION: Position = {
  id: "p1",
  ticker: "VWCE.DE",
  name: "Vanguard FTSE All-World",
  quantity: 10,
  avgPrice: 100,
  broker: "TR",
  currency: "EUR",
  isDerivative: false,
  assetClass: "fund",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const PRICES = {
  "VWCE.DE": {
    symbol: "VWCE.DE",
    close: 120,
    currency: "EUR",
    date: "2026-10-02",
    fetchedAt: "2026-10-02T17:00:00.000Z",
    previousClose: 119,
  },
};

const FX = { asOf: "2026-10-02", rates: { USD: 1, EUR: 1.1 } };

/** Close the price route answers with; a test changes it to simulate a market move. */
let currentClose = PRICES["VWCE.DE"].close;

/** API responses per route; every call returns NEW objects. */
function respond(url: string): unknown {
  if (url.startsWith("/api/positions")) return [{ ...POSITION }];
  if (url.startsWith("/api/prices/fx")) return { ...FX, rates: { ...FX.rates } };
  if (url.startsWith("/api/prices")) return { "VWCE.DE": { ...PRICES["VWCE.DE"], close: currentClose } };
  throw new Error(`Unexpected route in test: ${url}`);
}

const fetchMock = vi.fn((input: RequestInfo | URL) =>
  Promise.resolve(new Response(JSON.stringify(respond(String(input))), { status: 200 })),
);

const calls = (prefix: string): number =>
  fetchMock.mock.calls.filter(
    ([input]) => String(input).startsWith(prefix) && !String(input).startsWith(`${prefix}/fx`),
  ).length;

/** Consumer of the data ONLY. */
function DataConsumer() {
  const { agg } = usePortfolioData();
  return <p data-testid="value">{agg.marketValue}</p>;
}

function renderProvider() {
  return render(
    <PortfolioDataProvider initialPositions={[POSITION]}>
      <DataConsumer />
    </PortfolioDataProvider>,
  );
}

function returnToTab() {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("PortfolioDataProvider", () => {
  beforeEach(() => {
    currentClose = PRICES["VWCE.DE"].close;
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    // jsdom starts as a hidden tab; the auto-refresh only runs while the tab is visible.
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the new market value after a refresh when the user returns to the tab", async () => {
    renderProvider();
    // 10 units x 120 close.
    await waitFor(() => expect(screen.getByTestId("value")).toHaveTextContent("1200"));

    currentClose = 130;
    returnToTab();

    // 10 units x 130 close.
    await waitFor(() => expect(screen.getByTestId("value")).toHaveTextContent("1300"));
  });

  it("refreshes only once when returning to the tab (no double focus trigger)", async () => {
    renderProvider();
    await waitFor(() => expect(calls("/api/prices")).toBe(1));
    const positionsBefore = calls("/api/positions");

    returnToTab();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(calls("/api/positions")).toBe(positionsBefore + 1));
    await waitFor(() => expect(calls("/api/prices")).toBe(2));
  });
});
