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

/** A destination fund with its own buys (2020-2026) around the scenario's transfer, then a sale of everything in 2027. */
const withDestinationBuys = scenario.chain((s) =>
  fc
    .array(
      fc.record({
        quantity: fc.double({ min: 0.001, max: 1000, noNaN: true }),
        price: fc.double({ min: 1, max: 1000, noNaN: true }),
        day: fc.integer({ min: 0, max: 7 * 365 - 1 }),
      }),
      { maxLength: 6 },
    )
    .map((buys) => {
      const own: TradeLot[] = buys.map((b, i) => ({
        id: `d${i}`,
        kind: "buy",
        quantity: b.quantity,
        price: b.price,
        fees: 0,
        tradedAt: dateOf(b.day),
      }));
      const held = own.reduce((sum, l) => sum + l.quantity, 0) + s.unitsIn;
      const sale: TradeLot = { id: "sell", kind: "sell", quantity: held, price: 1, fees: 0, tradedAt: "2027-06-01" };
      return { ...s, destination: [...s.destination, ...own, sale] };
    }),
);

describe("fund transfers — date and order properties", () => {
  it("every inherited piece carries the date of a source purchase, never the transfer date", () => {
    fc.assert(
      fc.property(scenario, ({ source, destination }) => {
        const dates = new Set(source.filter((l) => l.kind === "buy").map((l) => l.tradedAt));
        const pieces = resolveFundTransfers([source, destination]).get("t") ?? [];
        return pieces.length > 0 && pieces.every((p) => dates.has(p.tradedAt));
      }),
      PROPERTY_PARAMS,
    );
  });

  it("a later sale of the destination consumes its lots in acquisition-date order", () => {
    fc.assert(
      fc.property(withDestinationBuys, ({ source, destination }) => {
        const inherited = resolveFundTransfers([source, destination]);
        const sale = walkLots(destination, { inherited }).sales.at(-1);
        const dates = (sale?.matched ?? []).map((m) => m.tradedAt);
        return dates.every((date, i) => i === 0 || (dates[i - 1] ?? "") <= date);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("a chain A → B → C keeps the total cost", () => {
    fc.assert(
      fc.property(scenario, fc.double({ min: 0.001, max: 5000, noNaN: true }), ({ source, destination }, unitsC) => {
        const received = destination.reduce((sum, l) => sum + l.quantity, 0);
        const b = [
          ...destination,
          {
            id: "outB",
            kind: "transfer_out" as const,
            transferId: "t2",
            quantity: received,
            price: 0,
            fees: 0,
            tradedAt: "2026-01-01",
          },
        ];
        const c: TradeLot[] = [
          {
            id: "inC",
            kind: "transfer_in",
            transferId: "t2",
            quantity: unitsC,
            price: 0,
            fees: 0,
            tradedAt: "2026-01-01",
          },
        ];
        const inherited = resolveFundTransfers([source, b, c]);
        const inA = cost(walkLots(source).transfers.flatMap((t) => t.matched));
        const feesIn = destination.reduce((sum, l) => sum + l.fees, 0);
        return close(cost(walkLots(c, { inherited }).open), inA + feesIn);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("a history without transfers walks exactly as without the option", () => {
    fc.assert(
      fc.property(scenario, ({ source }) => {
        const plain = source.filter((l) => l.kind === "buy");
        const inherited = resolveFundTransfers([plain]);
        return JSON.stringify(walkLots(plain, { inherited })) === JSON.stringify(walkLots(plain));
      }),
      PROPERTY_PARAMS,
    );
  });
});
