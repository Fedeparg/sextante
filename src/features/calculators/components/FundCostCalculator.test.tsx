import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import CalculatorStateProvider from "./CalculatorState";
import FundCostCalculator from "./FundCostCalculator";

// See `CompoundCalculator.test.tsx`: no charts or scenario API in jsdom.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("./ScenarioPanel", () => ({ default: () => null }));

function renderAt(search: string) {
  window.history.replaceState(null, "", `/calculadoras/comisiones-fondos${search}`);
  return renderWithIntl(
    <CalculatorStateProvider slug="comisiones-fondos">
      <FundCostCalculator />
    </CalculatorStateProvider>,
  );
}

describe("FundCostCalculator summary", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/comisiones-fondos");
  });

  it("with the defaults the high-fee fund leaves you less", async () => {
    renderAt("");
    await waitFor(() => expect(screen.getByText(/te deja .* menos/u)).toBeInTheDocument());
  });

  it("when the 'high-fee' fund is actually cheaper it says it leaves you more, without a negative amount", async () => {
    // High TER 0.1 % against low-cost 0.2 % + 0.5 % custody: the first one ends up ahead.
    renderAt("?highTer=0.1&lowTer=0.2&custodyFee=0.5");
    const summary = await screen.findByText(/te deja .* más/u);
    expect(summary.textContent).not.toMatch(/[-−]\d/u);
  });
});
