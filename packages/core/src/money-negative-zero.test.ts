import { describe, expect, it } from "vitest";

import { formatTaxBox } from "./money.js";

// The user pastes these strings into Renta WEB: an amount that rounds to zero cents must never
// carry a minus sign.
describe("formatTaxBox and negative zero", () => {
  it.each([-0, -0.004, -0.0049999, -1e-12, 0.004, 0])("formats %d as 0,00", (value) => {
    expect(formatTaxBox(value)).toBe("0,00");
  });

  it("keeps the sign of a negative amount that rounds to at least one cent", () => {
    expect(formatTaxBox(-0.005)).toBe("-0,01");
    expect(formatTaxBox(-0.01)).toBe("-0,01");
    expect(formatTaxBox(-12.345)).toBe("-12,35");
  });
});
