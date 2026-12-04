import { screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import CalculatorStateProvider from "./CalculatorState";
import NetSalaryCalculator from "./NetSalaryCalculator";
import PayrollWithholdingCalculator from "./PayrollWithholdingCalculator";
import PensionReliefCalculator from "./PensionReliefCalculator";
import SelfEmployedTaxCalculator from "./SelfEmployedTaxCalculator";

vi.mock("./ScenarioPanel", () => ({ default: () => null }));

const MESSAGES = { es, en } as const;

const CALCULATORS: readonly (readonly [string, ComponentType])[] = [
  ["salario-bruto-neto", NetSalaryCalculator],
  ["irpf-nomina", PayrollWithholdingCalculator],
  ["irpf-autonomos", SelfEmployedTaxCalculator],
  ["desgravacion-plan-pensiones", PensionReliefCalculator],
];

function renderAt(slug: string, Component: ComponentType, query: string, locale: "es" | "en") {
  window.history.replaceState(null, "", `/calculadoras/${slug}${query}`);
  return renderWithIntl(
    <CalculatorStateProvider slug={slug}>
      <Component />
    </CalculatorStateProvider>,
    { locale },
  );
}

describe.each(CALCULATORS)("%s region prompt", (slug, Component) => {
  it.each(["es", "en"] as const)(
    "without a region, asks in %s to pick one and says where it does not apply",
    (locale) => {
      renderAt(slug, Component, "", locale);

      const texts = MESSAGES[locale].region;
      const note = screen.getByText(texts.prompt).closest("[role='note']");
      expect(note).not.toBeNull();
      expect(note).toHaveTextContent(texts.unsupportedNote);
    },
  );

  it.each(["es", "en"] as const)("with a region in the link, shows no prompt in %s", (locale) => {
    renderAt(slug, Component, "?region=madrid", locale);

    expect(screen.queryByText(MESSAGES[locale].region.prompt)).not.toBeInTheDocument();
  });
});
