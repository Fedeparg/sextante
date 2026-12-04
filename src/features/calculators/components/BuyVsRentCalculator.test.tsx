import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import BuyVsRentCalculator from "./BuyVsRentCalculator";
import CalculatorStateProvider from "./CalculatorState";

const MESSAGES = { es, en } as const;

describe("BuyVsRentCalculator result summary (mobile)", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    window.history.replaceState(null, "", "/calculadoras/hipoteca-vs-alquiler");
    // jsdom has no layout and no `scrollIntoView`.
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    scrollIntoView.mockReset();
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
      const texts = MESSAGES[locale].calculator.summary;

      // The summary repeats the full result's verdict, whatever the page's defaults are.
      const summary = screen.getByRole("complementary", { name: texts.label });
      // Testing Library collapses the page's whitespace (the no-break space before "€" included)
      // but not the query's, so the query is collapsed the same way.
      const verdict = (within(summary).getByRole("paragraph").textContent ?? "").replace(/\s+/gu, " ").trim();
      const results = screen.getByRole("region", { name: texts.results });
      expect(verdict).not.toBe("");
      expect(within(results).getByText(verdict)).toBeInTheDocument();

      // Reading order: the summary comes before the form, so a phone user sees it first.
      const firstField = screen.getAllByRole("spinbutton")[0];
      if (!firstField) throw new Error("No fields rendered");
      expect(summary.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      // A button, not an `#id` link: a fragment would stick to the URL and to "Copy link".
      fireEvent.click(within(summary).getByRole("button", { name: texts.jump }));
      expect(document.activeElement).toBe(results);
      expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
      expect(window.location.hash).toBe("");
    },
  );
});
