import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { resolveFundTransfers } from "./fund-transfers.js";
import { walkLots, type OpenLot, type TradeLot } from "./plusvalias.js";

const DAY = 86_400_000;
const dateOf = (day: number) => new Date(Date.UTC(2020, 0, 1) + day * DAY).toISOString().slice(0, 10);

/** Source purchases (2020-2024), then a transfer of a share of the units in 2025 to another fund. */
const scenario = fc
  .record({
    purchases: fc.array(
      fc.record({
        quantity: fc.double({ min: 0.001, max: 1000, noNaN: true }),
        price: fc.double({ min: 0, max: 1000, noNaN: true }),
        fees: fc.double({ min: 0, max: 20, noNaN: true }),
        day: fc.integer({ min: 0, max: 5 * 365 - 1 }),
      }),
      { minLength: 1, maxLength: 8 },
    ),
    share: fc.double({ min: 0.01, max: 1, noNaN: true }),
    unitsIn: fc.double({ min: 0.001, max: 10_000, noNaN: true }),
    feesIn: fc.double({ min: 0, max: 20, noNaN: true }),
  })
  .map(({ purchases, share, unitsIn, feesIn }) => {
    const source: TradeLot[] = purchases.map((p, i) => ({
      id: `p${i}`,
      kind: "buy",
      quantity: p.quantity,
      price: p.price,
      fees: p.fees,
      tradedAt: dateOf(p.day),
      // A price of 0 with no fees would be read as a bonus issue; the transfer rules do not depend on it.
      ...(p.price === 0 ? { price: 1 } : {}),
    }));
    const bought = source.reduce((sum, l) => sum + l.quantity, 0);
    const outLeg: TradeLot = {
      id: "out",
      kind: "transfer_out",
      transferId: "t",
      quantity: bought * share,
      price: 0,
      fees: 0,
      tradedAt: "2025-06-01",
    };
    const inLeg: TradeLot = {
      id: "in",
      kind: "transfer_in",
      transferId: "t",
      quantity: unitsIn,
      price: 0,
      fees: feesIn,
      tradedAt: "2025-06-01",
    };
    return { source: [...source, outLeg], destination: [inLeg], bought, unitsIn, feesIn };
  });

const cost = (lots: readonly OpenLot[]) => lots.reduce((sum, l) => sum + l.quantity * (l.price + l.feesPerUnit), 0);
const units = (lots: readonly OpenLot[]) => lots.reduce((sum, l) => sum + l.quantity, 0);
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));

describe("fund transfers — properties", () => {
  it("conserves the cost basis: received = transferred out + the transfer fees", () => {
    fc.assert(
      fc.property(scenario, ({ source, destination, feesIn }) => {
        const inherited = resolveFundTransfers([source, destination]);
        const leg = walkLots(source).transfers[0];
        const received = walkLots(destination, { inherited }).open;
        return leg !== undefined && close(cost(received), cost(leg.matched) + feesIn);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("conserves the source cost: what stays + what leaves = what was bought", () => {
    fc.assert(
      fc.property(scenario, ({ source }) => {
        const walk = walkLots(source);
        const leaving = walk.transfers.flatMap((t) => t.matched);
        const purchases = source.filter((l) => l.kind === "buy");
        const bought = purchases.reduce((sum, l) => sum + l.quantity * l.price + l.fees, 0);
        return close(cost(walk.open) + cost(leaving), bought);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("conserves units on both legs and realises no gain", () => {
    fc.assert(
      fc.property(scenario, ({ source, destination, bought, unitsIn }) => {
        const inherited = resolveFundTransfers([source, destination]);
        const walk = walkLots(source);
        const leg = walk.transfers[0];
        const received = walkLots(destination, { inherited }).open;
        return (
          walk.sales.length === 0 &&
          leg !== undefined &&
          close(units(walk.open) + leg.quantity, bought) &&
          close(units(received), unitsIn)
        );
      }),
      PROPERTY_PARAMS,
    );
  });
});
