import { screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";
import { CALCULATORS } from "../registry";

import CalculatorBody from "./CalculatorBody";
import CalculatorShell from "./CalculatorShell";

// The charts (recharts) need layout measurements jsdom does not provide, and the scenario panel
// talks to the API: what matters here is that every calculator's fields and results render.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("@/shared/charts/BreakdownDonut", () => ({ default: () => null }));
vi.mock("./ScenarioPanel", () => ({ default: () => null }));
// `next/dynamic` never resolves outside Next's bundler. `React.lazy` + `Suspense` is the same
// contract (a loader returning `{ default: Component }`), so the real `CALCULATOR_COMPONENTS` map
// and its import paths are exercised.
vi.mock("next/dynamic", async () => {
  const { lazy, Suspense, createElement } = await import("react");
  return {
    default: (loader: () => Promise<{ default: ComponentType }>) => {
      const Lazy = lazy(loader);
      return function Dynamic() {
        return createElement(Suspense, { fallback: null }, createElement(Lazy));
      };
    },
  };
});

const MESSAGES = { es, en } as const;

/**
 * Every calculator in the registry, rendered the way its page renders it (shell + body) with its
 * default inputs, in both languages. The core tests prove the formulas; this proves that each page
 * mounts, shows numbers instead of `NaN`/`Infinity`/raw message keys, and carries the "not advice"
 * notice. A calculator added to the registry is covered without touching this file.
 */
describe.each(CALCULATORS.map((calculator) => calculator.slug))("%s", (slug) => {
  beforeEach(() => {
    window.history.replaceState(null, "", `/calculadoras/${slug}`);
  });

  it.each(["es", "en"] as const)("renders its defaults in %s with the not-advice notice", async (locale) => {
    const { container } = renderWithIntl(
      <CalculatorShell title="Title" intro="Intro" slug={slug}>
        <CalculatorBody slug={slug} />
      </CalculatorShell>,
      { locale },
    );

    // `next/dynamic` resolves the calculator asynchronously: wait for its fields (numeric inputs,
    // or the selects of the financial health quiz).
    await waitFor(() =>
      expect(screen.queryAllByRole("spinbutton").length + screen.queryAllByRole("combobox").length).toBeGreaterThan(0),
    );
    expect(screen.getByText(MESSAGES[locale].common.disclaimerShort)).toBeInTheDocument();

    const text = container.textContent ?? "";
    expect(text).not.toMatch(/NaN|Infinity|undefined/);
    // next-intl falls back to the key path when a message is missing ("calc.hipoteca-fija.x").
    expect(text).not.toMatch(/\bcalc\.[a-z-]+\.|\bcommon\.[a-zA-Z]+\b/);
  });
});

describe("rendered amounts follow the page language", () => {
  // Wealth tax defaults: 1,500,000 wealth - 300,000 residence - 700,000 minimum = 500,000 base.
  // Tax from Ley 19/1991 art. 30: 167,129.45 x 0.2% + 167,123.43 x 0.3% + 165,747.12 x 0.5%
  // = 334.26 + 501.37 + 828.74 = 1,664.36, shown in whole euros.
  // Spanish: no grouping below 10,000 and "€" after the number; English: "€" first, comma groups.
  it.each([
    ["es", /^1664\s€$/u, /^500\.000\s€$/u],
    ["en", /^€1,664$/u, /^€500,000$/u],
  ] as const)("the wealth tax result in %s", async (locale, tax, base) => {
    window.history.replaceState(null, "", "/calculadoras/impuesto-patrimonio");

    renderWithIntl(
      <CalculatorShell title="Title" intro="Intro" slug="impuesto-patrimonio">
        <CalculatorBody slug="impuesto-patrimonio" />
      </CalculatorShell>,
      { locale },
    );

    expect(await screen.findAllByText(tax)).not.toHaveLength(0);
    expect(screen.getAllByText(base)).not.toHaveLength(0);
  });
});
