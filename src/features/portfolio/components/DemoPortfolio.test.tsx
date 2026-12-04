import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildRealisedGainsReport } from "@sextante/core/fiscal/realised-gains";
import { aggregatePortfolio } from "@sextante/core/portfolio/aggregate";
import { apiFetch, apiJson } from "@/shared/api/client";
import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import { buildDemoPortfolio } from "../demo/build";
import DemoPortfolio from "./DemoPortfolio";

// The charts (recharts) need layout measurements jsdom does not provide. The time series records
// the points it receives, so a test can check where the history ends.
const chart = vi.hoisted(() => ({ lastDates: [] as string[] }));
vi.mock("@/shared/charts/TimeSeriesChart", () => ({
  default: ({ data }: { data: readonly { date?: unknown }[] }) => {
    chart.lastDates.push(String(data.at(-1)?.date));
    return null;
  },
}));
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
  chart.lastDates = [];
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

  it("shows the realised gain of the sample's FIFO sale in the tax report", () => {
    // Hand derivation of the Iberdrola sale on 2025-06-20 (EUR, so no conversion):
    //   transfer value    = 250 × 16.80 − 6 fees                              = 4,194.00 €
    //   FIFO acquisition  = 200 × 11.20 + 5 fees (first lot, whole)          = 2,245.00 €
    //                     + 50 × 10.40 + 3 × 50/150 fees (second lot, part)  =   521.00 €
    //   gain              = 4,194.00 − 2,766.00                              = 1,428.00 €
    const report = buildRealisedGainsReport(demo.realisedGains.positions, demo.realisedGains.rates);
    const sale = report.years
      .flatMap((year) => year.sales)
      .find((s) => s.positionId === "demo-iberdrola" && s.tradedAt === "2025-06-20");
    expect(sale?.gain).toBeCloseTo(1428, 6);

    renderWithIntl(<DemoPortfolio />);
    const taxReport = screen.getByRole("region", { name: "Declaración de la Renta" });
    // The report opens on the last closed tax year, the one with the sale.
    expect(within(taxReport).getByRole("combobox", { name: "Ejercicio" })).toHaveValue("2025");
    const rows = within(taxReport)
      .getAllByRole("row")
      .filter((row) => row.textContent?.includes("Iberdrola"));
    expect(rows.length).toBeGreaterThan(0);
    // es-ES does not group four-digit amounts: "+1428,00 €".
    for (const row of rows) expect(row.textContent).toContain(es.formatSignedCurrency(1428, "EUR"));
  });

  it("lists the positions read-only and renders no control that needs an account", () => {
    const { container } = renderWithIntl(<DemoPortfolio />);

    const positions = screen.getByRole("region", { name: "Posiciones" });
    // The list opens on the open positions; the closed one (Inditex) sits behind the filter.
    for (const position of demo.positions.filter((p) => p.quantity > 0)) {
      expect(within(positions).getAllByText(position.name ?? position.ticker).length).toBeGreaterThan(0);
      // A row does not open the detail panel: it would load the trades from the API and offer
      // editing, deleting and recording trades.
      expect(
        within(positions).queryByRole("button", { name: new RegExp(position.ticker.replace(".", "\\.")) }),
      ).toBeNull();
    }
    // Searching and filtering only read what is on screen: they stay.
    expect(within(positions).getByRole("searchbox", { name: "Buscar posiciones" })).toBeInTheDocument();

    // Nothing that writes: no add, import, goal, income or carried-loss forms…
    expect(container.querySelector("form")).toBeNull();
    for (const text of [
      "Añadir posición",
      "Importar de Trade Republic",
      "Definirlo",
      /Ver y editar los cobros/,
      /Pérdidas de años anteriores pendientes/,
    ]) {
      expect(screen.queryByText(text)).toBeNull();
    }
    // …no classification control in the report (every sample position has an asset class)…
    expect(Object.values(demo.realisedGains.assetClasses)).not.toContain(null);
    // …and no link into the private portfolio, which would only bounce the visitor to the login.
    expect(container.querySelectorAll('a[href^="/portfolio"], a[href^="/en/portfolio"]')).toHaveLength(0);
  });

  it("keeps a heading outline: no section title shares its level with the headings it contains", () => {
    const { container } = renderWithIntl(<DemoPortfolio />);
    const level = (element: Element | null) =>
      element && /^H[1-6]$/.test(element.tagName) ? Number(element.tagName[1]) : null;

    const sections = container.querySelectorAll("section[aria-labelledby]");
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      const title = level(document.getElementById(section.getAttribute("aria-labelledby") ?? ""));
      if (title === null) continue;
      for (const heading of section.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
        if (heading.id === section.getAttribute("aria-labelledby")) continue;
        expect(level(heading), heading.textContent ?? "").toBeGreaterThan(title);
      }
    }
  });

  it("keeps to the sample's own dates when the real clock is years ahead", () => {
    vi.setSystemTime(new Date("2031-03-01T10:00:00Z"));
    renderWithIntl(<DemoPortfolio />);

    // The year-to-date gain is the sample's year, not an empty 2031.
    expect(screen.getByText("Este año")).toBeInTheDocument();
    // The history (with its live point) ends on the sample's as-of date.
    expect(chart.lastDates.at(-1)).toBe(demo.asOf);
    // The tax report still opens on the sample's last closed year, with no "2031 (en curso)".
    const taxReport = screen.getByRole("region", { name: "Declaración de la Renta" });
    expect(within(taxReport).getByRole("combobox", { name: "Ejercicio" })).toHaveValue("2025");
    expect(within(taxReport).queryByRole("option", { name: /2031/ })).toBeNull();
  });

  it("does not count as tax report usage in the analytics", () => {
    const track = vi.fn();
    vi.stubGlobal("umami", { track });
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderWithIntl(<DemoPortfolio />);

    const taxReport = screen.getByRole("region", { name: "Declaración de la Renta" });
    fireEvent.change(within(taxReport).getByRole("combobox", { name: "Ejercicio" }), { target: { value: "2024" } });
    fireEvent.click(within(taxReport).getByRole("button", { name: "Imprimir o guardar en PDF" }));

    expect(track).not.toHaveBeenCalled();
    print.mockRestore();
  });
});
