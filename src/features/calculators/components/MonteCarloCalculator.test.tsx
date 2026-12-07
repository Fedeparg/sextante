import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  classicTargetSuccessRate,
  simulateFire,
  type MonteCarloInput,
} from "@sextante/core/calculators/fire-montecarlo";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import CalculatorStateProvider from "./CalculatorState";
import MonteCarloCalculator from "./MonteCarloCalculator";

// Recharts needs layout measurements jsdom does not provide, and the scenario panel talks to the
// API: the fields and figures are what matter here.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("./ScenarioPanel", () => ({ default: () => null }));

const MESSAGES = { es, en } as const;

function renderMonteCarlo(locale: "es" | "en" = "es") {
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

const DEFAULTS: MonteCarloInput = {
  annualExpenses: 24000,
  currentSavings: 20000,
  monthlySavings: 800,
  annualReturn: 5,
  volatility: 15,
  withdrawalRate: 4,
  retirementYears: 40,
  returnModel: { kind: "lognormal" },
};

const { formatPercent } = getFormatters("es");
const texts = es.calc["simulador-montecarlo"];

describe("MonteCarloCalculator — retirement plan and flexible spending", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/simulador-montecarlo");
  });

  it("starts with the plan off and fixed spending, without the plan's extra figures", () => {
    renderMonteCarlo();
    expect(screen.getByRole("spinbutton", { name: texts.statePensionMonthly })).toHaveValue("0");
    expect(screen.getByRole("spinbutton", { name: texts.withdrawalGainShare })).toHaveValue("0");
    expect(screen.getByRole("spinbutton", { name: texts.guardrailCut })).toHaveValue("0");
    // The trigger only matters once there is a cut.
    expect(screen.queryByRole("spinbutton", { name: texts.guardrailDrawdown })).toBeNull();
    expect(headlineSuccess(texts.successRate)).toBe(formatPercent(simulateFire(DEFAULTS).successRate * 100));
    expect(screen.queryByText(texts.classicSuccess)).toBeNull();
    expect(screen.queryByText(texts.planNote)).toBeNull();
  });

  it("applies a shared link with a pension, taxes and a guardrail, under the MCP field names", async () => {
    const plan = {
      currentAge: 40,
      statePensionMonthly: 1000,
      withdrawalGainShare: 40,
      guardrailCut: 15,
      guardrailDrawdown: 25,
    };
    const query = new URLSearchParams(Object.entries(plan).map(([k, v]) => [k, String(v)]));
    window.history.replaceState(null, "", `/calculadoras/simulador-montecarlo?${query.toString()}`);
    renderMonteCarlo();

    const expected = simulateFire({ ...DEFAULTS, ...plan }).successRate;
    await waitFor(() => expect(headlineSuccess(texts.successRate)).toBe(formatPercent(expected * 100)));
  });

  it("with a pension, explains the trade-off and shows the success of retiring at the classic target", async () => {
    window.history.replaceState(null, "", "/calculadoras/simulador-montecarlo?currentAge=35&statePensionMonthly=2000");
    renderMonteCarlo();

    const classic = classicTargetSuccessRate({ ...DEFAULTS, currentAge: 35, statePensionMonthly: 2000 });
    await waitFor(() => expect(headlineSuccess(texts.classicSuccess)).toBe(formatPercent(classic * 100)));
    expect(screen.getByText(texts.planNote)).toBeInTheDocument();
  });

  it("shows the guardrail's trigger once there is a cut", async () => {
    const user = userEvent.setup();
    renderMonteCarlo();

    const cut = screen.getByRole("spinbutton", { name: texts.guardrailCut });
    await user.clear(cut);
    await user.type(cut, "10");

    expect(screen.getByRole("spinbutton", { name: texts.guardrailDrawdown })).toHaveValue("20");
    await waitFor(() => expect(window.location.search).toBe("?guardrailCut=10"));
  });
});
