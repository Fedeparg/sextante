import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import CalculatorStateProvider from "./CalculatorState";
import MonteCarloCalculator from "./MonteCarloCalculator";

// Recharts needs layout measurements jsdom does not provide; the figures are what matter here.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));

const MESSAGES = { es, en } as const;

function renderMonteCarlo(locale: "es" | "en") {
  return renderWithIntl(
    <CalculatorStateProvider slug="simulador-montecarlo">
      <MonteCarloCalculator />
    </CalculatorStateProvider>,
    { locale },
  );
}

/** The headline success probability: the value under its label in the highlighted stat. */
function headlineSuccess(label: string): string {
  const stat = screen.getAllByText(label).find((node) => node.tagName === "DIV")?.parentElement;
  if (!stat) throw new Error("Success-rate stat is missing");
  return (stat.textContent ?? "").replace(label, "");
}

/** The success cell of the sensitivity-table row for `rateLabel`. */
function tableSuccess(rateLabel: string): string {
  const table = screen.getByRole("table");
  const row = within(table).getByRole("rowheader", { name: rateLabel }).closest("tr");
  if (!row) throw new Error(`No sensitivity row for ${rateLabel}`);
  const cells = within(row).getAllByRole("cell");
  return cells.at(-1)?.textContent ?? "";
}

describe("MonteCarloCalculator: one rate, one success probability", () => {
  it.each([
    ["es", 4],
    ["en", 4],
    ["es", 3.5],
    ["en", 3.5],
  ] as const)("in %s, the headline and the table row at rate %s show the same figure", (locale, rate) => {
    window.history.replaceState(null, "", `/calculadoras/simulador-montecarlo?withdrawalRate=${rate}`);
    renderMonteCarlo(locale);

    const texts = MESSAGES[locale].calc["simulador-montecarlo"];
    const rateLabel = getFormatters(locale).formatPercent(rate);
    expect(tableSuccess(rateLabel)).toBe(headlineSuccess(texts.successRate));
  });
});

describe("MonteCarloCalculator: the chosen rate always has a table row", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/simulador-montecarlo?withdrawalRate=3.8");
  });

  it.each(["es", "en"] as const)("in %s, a rate outside the preset list gets its own row", (locale) => {
    renderMonteCarlo(locale);

    const texts = MESSAGES[locale].calc["simulador-montecarlo"];
    const rateLabel = getFormatters(locale).formatPercent(3.8);
    expect(tableSuccess(rateLabel)).toBe(headlineSuccess(texts.successRate));
  });
});

describe("MonteCarloCalculator: the table never shows a misleading or repeated rate", () => {
  it.each(["es", "en"] as const)("in %s, a zero rate adds no '0 %' row", (locale) => {
    window.history.replaceState(null, "", "/calculadoras/simulador-montecarlo?withdrawalRate=0");
    renderMonteCarlo(locale);

    const table = screen.getByRole("table");
    expect(within(table).queryByRole("rowheader", { name: getFormatters(locale).formatPercent(0) })).toBeNull();
    expect(within(table).getAllByRole("rowheader")).toHaveLength(5);
  });

  it.each(["es", "en"] as const)(
    "in %s, a rate that reads like a preset replaces it instead of adding a twin row",
    (locale) => {
      window.history.replaceState(null, "", "/calculadoras/simulador-montecarlo?withdrawalRate=4.001");
      renderMonteCarlo(locale);

      const texts = MESSAGES[locale].calc["simulador-montecarlo"];
      const rateLabel = getFormatters(locale).formatPercent(4.001);
      const table = screen.getByRole("table");
      expect(within(table).getAllByRole("rowheader", { name: rateLabel })).toHaveLength(1);
      expect(tableSuccess(rateLabel)).toBe(headlineSuccess(texts.successRate));
    },
  );
});
