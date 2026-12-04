import { screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import CalculatorStateProvider from "./CalculatorState";
import NetSalaryCalculator from "./NetSalaryCalculator";
import PensionReliefCalculator from "./PensionReliefCalculator";
import PayrollWithholdingCalculator from "./PayrollWithholdingCalculator";
import SelfEmployedTaxCalculator from "./SelfEmployedTaxCalculator";

vi.mock("./ScenarioPanel", () => ({ default: () => null }));

const MESSAGES = { es, en } as const;
type Locale = keyof typeof MESSAGES;

/**
 * One money format for every amount in a salary result block: thousands always grouped (also
 * for four digits, so "1.950,00 €" sits beside "23.124,00 €") and always two decimals.
 */
const MONEY: Record<Locale, RegExp> = {
  es: /^-?\d{1,3}(\.\d{3})*,\d{2}\s€$/u,
  en: /^-?€\d{1,3}(,\d{3})*\.\d{2}$/u,
};

type Case = {
  slug: "salario-bruto-neto" | "irpf-nomina" | "irpf-autonomos" | "desgravacion-plan-pensiones";
  Component: ComponentType;
  /** Message keys of the money stats (percentages are left out). */
  moneyKeys: (texts: Record<string, unknown>) => string[];
};

const pick =
  (...keys: string[]) =>
  (texts: Record<string, unknown>) =>
    keys.map((key) => {
      const label = texts[key];
      if (typeof label !== "string") throw new Error(`Missing label ${key}`);
      return label;
    });

const CASES: readonly Case[] = [
  {
    slug: "salario-bruto-neto",
    Component: NetSalaryCalculator,
    moneyKeys: pick("netPerPayment", "netAnnual", "socialSecurity", "incomeTax", "personalMinimum", "taxableBase"),
  },
  {
    slug: "irpf-nomina",
    Component: PayrollWithholdingCalculator,
    moneyKeys: pick(
      "withholdingPerPayment",
      "netPerPayment",
      "annualWithholding",
      "socialSecurityPerPayment",
      "grossPerPayment",
    ),
  },
  {
    slug: "irpf-autonomos",
    Component: SelfEmployedTaxCalculator,
    moneyKeys: pick(
      "incomeTax",
      "grossNetIncome",
      "difficultExpenses",
      "netIncome",
      "netAfterTax",
      "personalMinimum",
      "taxableBase",
    ),
  },
  {
    // The fourth IRPF calculator: same region prompt, same money format.
    slug: "desgravacion-plan-pensiones",
    Component: PensionReliefCalculator,
    moneyKeys: pick("taxSaving", "appliedContribution", "netCost"),
  },
];

/** The value shown under a stat's label. */
function statValue(label: string): string {
  const stat = screen.getByText(label, { selector: "div" }).parentElement;
  if (!stat) throw new Error(`No stat for ${label}`);
  return (stat.textContent ?? "").slice(label.length);
}

describe.each(CASES)("$slug results", ({ slug, Component, moneyKeys }) => {
  beforeEach(() => {
    window.history.replaceState(null, "", `/calculadoras/${slug}`);
  });

  it.each(["es", "en"] as const)("show every amount with grouped thousands and cents in %s", (locale) => {
    renderWithIntl(
      <CalculatorStateProvider slug={slug}>
        <Component />
      </CalculatorStateProvider>,
      { locale },
    );

    const texts = MESSAGES[locale].calc[slug] as Record<string, unknown>;
    for (const label of moneyKeys(texts)) {
      expect({ label, value: statValue(label) }).toEqual({ label, value: expect.stringMatching(MONEY[locale]) });
    }
  });
});
