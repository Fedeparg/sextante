import { fireEvent, screen, within } from "@testing-library/react";
import { computeBuyVsRent } from "@sextante/core/calculators/hipoteca-vs-alquiler";
import { beforeEach, describe, expect, it } from "vitest";

import { getFormatters } from "@/shared/format/format";
import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import BuyVsRentCalculator from "./BuyVsRentCalculator";
import CalculatorStateProvider from "./CalculatorState";

const MESSAGES = { es, en } as const;

/** The defaults of the page, so the expected verdict comes from the engine, not a magic number. */
const DEFAULTS = {
  purchasePrice: 250000,
  purchaseCosts: 25000,
  downPayment: 50000,
  mortgageRate: 3,
  mortgageTerm: 30,
  annualCostRate: 1,
  appreciationRate: 2,
  monthlyRent: 1000,
  rentGrowthRate: 2,
  investmentReturn: 5,
  horizonYears: 10,
  sellingCostsRate: 5,
};

describe("BuyVsRentCalculator result summary (mobile)", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/hipoteca-vs-alquiler");
  });

  it.each(["es", "en"] as const)(
    "in %s, states the verdict before the first field and jumps to the result",
    (locale) => {
      renderWithIntl(
        <CalculatorStateProvider slug="hipoteca-vs-alquiler">
          <BuyVsRentCalculator />
        </CalculatorStateProvider>,
        { locale },
      );

      const messages = MESSAGES[locale];
      const texts = messages.calc["hipoteca-vs-alquiler"];
      const result = computeBuyVsRent(DEFAULTS);
      // `toHaveTextContent` collapses whitespace, including the no-break space `Intl` puts before "€".
      const amount = getFormatters(locale).formatEUR(Math.abs(result.difference)).replace(/\s/gu, " ");

      const summary = screen.getByRole("complementary", { name: messages.calculator.summary.label });
      expect(summary).toHaveTextContent(amount);
      expect(summary).toHaveTextContent(result.cheaper === "buy" ? texts.optionBuy : texts.optionRent);

      // Reading order: the summary comes before the form, so a phone user sees it first.
      const firstField = screen.getAllByRole("spinbutton")[0];
      if (!firstField) throw new Error("No fields rendered");
      expect(summary.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      // A button, not an `#id` link: a fragment would stick to the URL and to "Copy link".
      const jump = within(summary).getByRole("button", { name: messages.calculator.summary.jump });
      fireEvent.click(jump);
      expect(document.activeElement).toHaveTextContent(texts.buyNetCost);
      expect(window.location.hash).toBe("");
    },
  );
});
