import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { aggregatePortfolio } from "@sextante/core/portfolio/aggregate";
import { apiFetch, apiJson } from "@/shared/api/client";
import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import { buildDemoPortfolio } from "../demo/build";
import DemoPortfolio from "./DemoPortfolio";

// The charts (recharts) need layout measurements jsdom does not provide; the series they receive
// is covered by the demo model's tests.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("@/shared/charts/BreakdownDonut", () => ({ default: () => null }));
// The tax report's income section asks for the App Router (it refreshes the page after a save).
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
// Spies on the app's HTTP helpers, on top of the global `fetch` stub: any read or write through
// them would show up here even if it never reached `fetch`.
vi.mock("@/shared/api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/client")>();
  return { ...actual, apiFetch: vi.fn(actual.apiFetch), apiJson: vi.fn(actual.apiJson) };
});

const fetchMock = vi.fn<typeof fetch>(() => Promise.reject(new Error("The demo must not touch the network")));

/** A real date after the sample's as-of date; the clock test moves it years ahead. */
const NOW = new Date("2026-12-04T10:00:00Z");

beforeEach(() => {
  fetchMock.mockClear();
  vi.mocked(apiFetch).mockClear();
  vi.mocked(apiJson).mockClear();
  vi.stubGlobal("fetch", fetchMock);
  // Only the clock and the intervals are faked: React keeps its real `setTimeout` scheduling.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const demo = buildDemoPortfolio();
const es = getFormatters("es");

function expectNoNetwork() {
  expect(fetchMock).not.toHaveBeenCalled();
  expect(apiFetch).not.toHaveBeenCalled();
  expect(apiJson).not.toHaveBeenCalled();
}

describe("DemoPortfolio", () => {
  it("renders without any network call, also when the live portfolio would refresh", () => {
    renderWithIntl(<DemoPortfolio />);
    expectNoNetwork();

    // What makes the live portfolio re-read the API: its slow poll and returning to the tab.
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expectNoNetwork();
  });

  it("shows the market value and the gain that core computes for the sample", () => {
    const agg = aggregatePortfolio({
      positions: demo.positions,
      prices: demo.prices,
      rates: demo.rates,
      display: "EUR",
    });
    // Hand check of the total on 2026-11-27, at 1.158 USD per EUR:
    //   EUR: 120 × 142.30 + 80 × 362.75 + 100 × 19.10 + 25 × 610.45        = 63,267.25 €
    //   USD: (17 × 277.55 + 12 × 485.20) / 1.158 = 10,540.75 / 1.158        =  9,102.55 €
    //   Total                                                                = 72,369.80 €
    expect(agg.marketValue).toBeCloseTo(72_369.8, 2);

    const { container } = renderWithIntl(<DemoPortfolio />);
    const text = container.textContent ?? "";
    expect(text).toContain(es.formatCurrency(agg.marketValue, "EUR"));
    expect(text).toContain(es.formatCurrency(agg.invested, "EUR"));
    expect(text).toContain(es.formatSignedCurrency(agg.pnlAbs, "EUR"));
  });
});
