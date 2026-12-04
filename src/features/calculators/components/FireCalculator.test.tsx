import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { computeFire, type FireInput } from "@sextante/core/calculators/fire";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import es from "../../../../messages/es.json";

import CalculatorStateProvider from "./CalculatorState";
import FireCalculator from "./FireCalculator";

// The charts (recharts) need layout measurements jsdom does not provide, and the scenario
// panel talks to the API: only the fields and results matter here.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("@/shared/charts/BreakdownDonut", () => ({ default: () => null }));
vi.mock("./ScenarioPanel", () => ({ default: () => null }));

const DEFAULTS: FireInput = {
  annualExpenses: 24000,
  currentSavings: 20000,
  savings: 800,
  frequency: "monthly",
  annualReturn: 5,
  withdrawalRate: 4,
  savingsGrowth: 0,
};

function renderFire() {
  return renderWithIntl(
    <CalculatorStateProvider slug="independencia-financiera">
      <FireCalculator />
    </CalculatorStateProvider>,
  );
}

/** Value text of a `Stat`, looked up by its label. */
function statValue(label: string): string {
  return screen.getByText(label).parentElement?.textContent?.replace(label, "") ?? "";
}

const { formatEUR } = getFormatters("es");
const texts = es.calc["independencia-financiera"];

describe("FireCalculator — retirement plan", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/independencia-financiera");
  });

  it("starts with the plan off: the classic 25× target and a clean URL", async () => {
    renderFire();
    expect(statValue(texts.fireNumber)).toBe(formatEUR(600000));
    expect(screen.getByRole("spinbutton", { name: texts.statePensionMonthly })).toHaveValue("0");
    expect(screen.getByRole("spinbutton", { name: texts.partTimeMonthly })).toHaveValue("0");
    expect(screen.getByRole("combobox", { name: texts.withdrawalTax })).toHaveValue("none");
    // The gain share only matters with the tax on.
    expect(screen.queryByRole("spinbutton", { name: texts.withdrawalGainShare })).toBeNull();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("applies a shared link with a pension and part-time income", async () => {
    const plan = {
      currentAge: 50,
      statePensionMonthly: 1100,
      statePensionAge: 66,
      partTimeMonthly: 700,
      partTimeUntilAge: 58,
    };
    const query = new URLSearchParams(Object.entries(plan).map(([k, v]) => [k, String(v)]));
    window.history.replaceState(null, "", `/calculadoras/independencia-financiera?${query.toString()}`);
    renderFire();

    const expected = computeFire({ ...DEFAULTS, ...plan }).fireNumber;
    expect(expected).toBeLessThan(600000);
    await waitFor(() => expect(statValue(texts.fireNumber)).toBe(formatEUR(expected)));
  });

  it("taxes withdrawals on the chosen gain share when the option is on", async () => {
    const user = userEvent.setup();
    renderFire();

    await user.selectOptions(screen.getByRole("combobox", { name: texts.withdrawalTax }), "savings");
    const share = screen.getByRole("spinbutton", { name: texts.withdrawalGainShare });
    await user.clear(share);
    await user.type(share, "60");

    const expected = computeFire({ ...DEFAULTS, withdrawalGainShare: 60 }).fireNumber;
    expect(statValue(texts.fireNumber)).toBe(formatEUR(expected));
    await waitFor(() => expect(window.location.search).toBe("?withdrawalTax=savings&withdrawalGainShare=60"));
  });
});
