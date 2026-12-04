import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { defined } from "@sextante/core/assert";
import { computeFire, type FireInput } from "@sextante/core/calculators/fire";
// A test is never bundled: importing the server-only zod schema here keeps zod out of the client.
// eslint-disable-next-line no-restricted-imports -- checks saved scenarios against the MCP input schema
import { fireSchema } from "@sextante/core/calculators/fire.schema";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import es from "../../../../messages/es.json";

import CalculatorStateProvider, { useCalculatorState } from "./CalculatorState";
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
      <StateProbe />
    </CalculatorStateProvider>,
  );
}

/** Value text of a `Stat`, looked up by its label. */
function statValue(label: string): string {
  return screen.getByText(label).parentElement?.textContent?.replace(label, "") ?? "";
}

const { formatEUR } = getFormatters("es");
const texts = es.calc["independencia-financiera"];

/** Exposes the calculator state that the scenario panel saves and applies. */
let state: ReturnType<typeof useCalculatorState> | null = null;
const captureState = (current: ReturnType<typeof useCalculatorState>) => {
  state = current;
};
function StateProbe() {
  const current = useCalculatorState();
  useEffect(() => captureState(current));
  return null;
}

describe("FireCalculator — retirement plan", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/independencia-financiera");
    state = null;
  });

  it("starts with the plan off: the classic 25× target and a clean URL", async () => {
    renderFire();
    expect(statValue(texts.fireNumber)).toBe(formatEUR(600000));
    expect(screen.getByRole("spinbutton", { name: texts.statePensionMonthly })).toHaveValue("0");
    expect(screen.getByRole("spinbutton", { name: texts.partTimeMonthly })).toHaveValue("0");
    expect(screen.getByRole("spinbutton", { name: texts.withdrawalGainShare })).toHaveValue("0");
    expect(screen.queryByText(texts.planTargetNote)).toBeNull();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("applies a shared link with a pension and part-time income, and explains the moving target", async () => {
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
    expect(screen.getByText(texts.planTargetNote)).toBeInTheDocument();
  });

  it("taxes withdrawals on the typed gain share; the target stays flat, so there is no moving-target note", async () => {
    const user = userEvent.setup();
    renderFire();

    const share = screen.getByRole("spinbutton", { name: texts.withdrawalGainShare });
    await user.clear(share);
    await user.type(share, "60");

    const expected = computeFire({ ...DEFAULTS, withdrawalGainShare: 60 }).fireNumber;
    expect(statValue(texts.fireNumber)).toBe(formatEUR(expected));
    expect(screen.queryByText(texts.planTargetNote)).toBeNull();
    await waitFor(() => expect(window.location.search).toBe("?withdrawalGainShare=60"));
  });

  it("a scenario saved on this page passes verbatim to the MCP calculator and round-trips", async () => {
    window.history.replaceState(
      null,
      "",
      "/calculadoras/independencia-financiera?currentAge=45&statePensionMonthly=900&withdrawalGainShare=30",
    );
    const { unmount } = renderFire();
    await waitFor(() => expect(state?.getInputs().statePensionMonthly).toBe(900));
    const saved = defined(state, "calculator state").getInputs();
    const shown = statValue(texts.fireNumber);

    // What `list_saved_scenarios` hands to MCP clients is valid `calculate` input, with the same result.
    const parsed = fireSchema.parse(saved);
    expect(formatEUR(computeFire(parsed).fireNumber)).toBe(shown);

    unmount();
    window.history.replaceState(null, "", "/calculadoras/independencia-financiera");
    renderFire();
    act(() => defined(state, "calculator state").applyInputs(saved));
    await waitFor(() => expect(statValue(texts.fireNumber)).toBe(shown));
  });
});
