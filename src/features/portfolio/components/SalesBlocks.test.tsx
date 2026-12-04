import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { buildRealisedGainsReport } from "@sextante/core/fiscal/realised-gains";
import { renderWithIntl } from "@/test/render";

import { buildDemoPortfolio } from "../demo/build";
import { PortfolioDemoProvider } from "../portfolio-demo";
import SalesBlocks from "./SalesBlocks";

// The classification control refreshes the page after a save, through the App Router.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

const demo = buildDemoPortfolio();
const report = buildRealisedGainsReport(demo.realisedGains.positions, demo.realisedGains.rates);
const year = report.years.find((y) => y.year === 2025);
if (!year) throw new Error("The sample must have sales in 2025");

/** The 2025 sales with no asset class known, so they all land in the "unclassified" block. */
const unclassified = (wrap: (ui: ReactElement) => ReactElement) =>
  renderWithIntl(wrap(<SalesBlocks year={year} showFx assetClasses={{}} boxes={null} />));

describe("SalesBlocks", () => {
  it("offers to classify an unclassified sale in the real portfolio", () => {
    unclassified((ui) => ui);
    expect(screen.getAllByRole("combobox", { name: "Clase de activo de IBE.MC" }).length).toBeGreaterThan(0);
  });

  it("never renders the classification control in the read-only demo", () => {
    unclassified((ui) => <PortfolioDemoProvider demo={demo}>{ui}</PortfolioDemoProvider>);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });
});
