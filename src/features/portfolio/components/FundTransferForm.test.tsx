import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Position } from "@sextante/core/portfolio/types";
import es from "../../../../messages/es.json";
import { renderWithIntl } from "@/test/render";

import FundTransferForm from "./FundTransferForm";

const fund = (id: string, ticker: string): Position => ({
  id,
  ticker,
  name: null,
  quantity: 1,
  avgPrice: 1,
  broker: null,
  currency: "EUR",
  isDerivative: false,
  assetClass: "fund",
  createdAt: "2026-01-01T00:00:00.000Z",
});

const destination = () => screen.getByRole<HTMLSelectElement>("combobox", { name: es.portfolio.lots.transferTo });

describe("FundTransferForm", () => {
  it("picks up destinations that arrive after it mounts, and drops one that disappears", () => {
    const props = { currency: "EUR", broker: null, submitting: false, onSubmit: vi.fn() };
    const { rerender } = renderWithIntl(<FundTransferForm {...props} destinations={[]} />);
    expect(destination().value).toBe("new");

    rerender(<FundTransferForm {...props} destinations={[fund("x", "FUNDX"), fund("y", "FUNDY")]} />);
    expect(destination().value).toBe("x");

    rerender(<FundTransferForm {...props} destinations={[fund("y", "FUNDY")]} />);
    expect(destination().value).toBe("y");
  });
});
