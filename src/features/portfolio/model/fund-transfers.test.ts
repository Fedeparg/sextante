import { describe, expect, it } from "vitest";

import type { Position, PositionLot } from "@sextante/core/portfolio/types";
import {
  hasFundTransfers,
  inheritedForSimulation,
  inheritedUnavailable,
  transferDestinations,
} from "./fund-transfers";

const position = (overrides: Partial<Position> & Pick<Position, "id">): Position => ({
  ticker: overrides.id.toUpperCase(),
  name: null,
  quantity: 1,
  avgPrice: 1,
  broker: null,
  currency: "EUR",
  isDerivative: false,
  assetClass: "fund",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const lot = (overrides: Partial<PositionLot> & Pick<PositionLot, "id" | "positionId">): PositionLot => ({
  kind: "buy",
  quantity: 1,
  price: 1,
  fees: 0,
  tradedAt: "2026-01-01",
  note: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  transferId: null,
  counterpartPositionId: null,
  ...overrides,
});

describe("transferDestinations", () => {
  it("offers the user's other funds in the same currency", () => {
    const source = position({ id: "z" });
    const all = [
      source,
      position({ id: "x" }),
      position({ id: "usd", currency: "USD" }),
      position({ id: "stock", assetClass: "stock" }),
      position({ id: "unknown", assetClass: null }),
    ];

    expect(transferDestinations(source, all).map((p) => p.id)).toEqual(["x"]);
  });

  it("offers nothing when the source is not a fund", () => {
    const source = position({ id: "s", assetClass: "stock" });

    expect(transferDestinations(source, [source, position({ id: "x" })])).toEqual([]);
  });
});

describe("inheritedForSimulation", () => {
  it("resolves what each in-leg inherits from the user's whole history", () => {
    // Z: 10 @ 50 on 2020-01-01, all 10 transferred on 2025-01-01 for 20 units of X.
    // X inherits 20 units costing 10 × 50 = 500 → 25 per unit, dated 2020-01-01.
    const inherited = inheritedForSimulation([
      lot({ id: "b", positionId: "z", quantity: 10, price: 50, tradedAt: "2020-01-01" }),
      lot({ id: "o", positionId: "z", kind: "transfer_out", quantity: 10, transferId: "o", tradedAt: "2025-01-01" }),
      lot({ id: "i", positionId: "x", kind: "transfer_in", quantity: 20, transferId: "o", tradedAt: "2025-01-01" }),
    ]);

    expect(inherited.get("o")).toEqual([
      { lotId: "i:b", tradedAt: "2020-01-01", quantity: 20, price: 25, feesPerUnit: 0 },
    ]);
  });
});

describe("hasFundTransfers", () => {
  it("tells whether any position of the report has a transfer leg", () => {
    const withLots = (kinds: PositionLot["kind"][]) => ({
      lots: kinds.map((kind, i) => lot({ id: `l${i}`, positionId: "p", kind })),
    });
    expect(hasFundTransfers([withLots(["buy"]), withLots(["transfer_in"])])).toBe(true);
    expect(hasFundTransfers([withLots(["buy", "sell"])])).toBe(false);
  });
});

describe("inheritedUnavailable", () => {
  it("is true only when a position received a transfer and the whole history failed to load", () => {
    expect(inheritedUnavailable(true, "error")).toBe(true);
    expect(inheritedUnavailable(true, "loading")).toBe(false);
    expect(inheritedUnavailable(true, "ready")).toBe(false);
    expect(inheritedUnavailable(false, "error")).toBe(false);
  });
});
