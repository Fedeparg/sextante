import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { grossUpForSavingsTax, savingsTax } from "./savings-tax.js";

const net = fc.double({ min: 0, max: 2e6, noNaN: true });
const share = fc.double({ min: 0, max: 100, noNaN: true });

describe("grossUpForSavingsTax — properties", () => {
  it("is the inverse of paying the tax: gross − tax(share × gross) = net", () => {
    fc.assert(
      fc.property(net, share, (n, s) => {
        const gross = grossUpForSavingsTax(n, s);
        const after = gross - savingsTax((s / 100) * gross).tax;
        return Math.abs(after - n) <= 1e-6 * Math.max(1, n);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("never withdraws less than the need, nor more than at the top 30% rate on all of it", () => {
    fc.assert(
      fc.property(net, share, (n, s) => {
        const gross = grossUpForSavingsTax(n, s);
        return gross >= n && gross <= n / (1 - 0.3 * (s / 100)) + 1e-9;
      }),
      PROPERTY_PARAMS,
    );
  });

  it("a larger gain share never lowers the gross withdrawal", () => {
    fc.assert(
      fc.property(net, share, share, (n, a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        return grossUpForSavingsTax(n, low) <= grossUpForSavingsTax(n, high) + 1e-9;
      }),
      PROPERTY_PARAMS,
    );
  });
});
