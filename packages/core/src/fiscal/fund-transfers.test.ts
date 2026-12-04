// Fund transfers (traspasos, art. 94.1.a Ley 35/2006): moving units from one investment fund to
// another computes no gain, and the new units keep the acquisition value and date of the ones
// transferred («las nuevas acciones o participaciones suscritas conservarán el valor y la fecha de
// adquisición de las acciones o participaciones transmitidas o reembolsadas»).
// Source: https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764#a94
//
// The golden case is the worked example of the AEAT Manual práctico de Renta 2025, chapter 11,
// "Régimen especial de diferimiento de la tributación":
// https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c11-ganancias-perdidas-patrimoniales/determinacion-importe-ganancias-perdidas-patrimon-especificas/transmisiones-reembolsos-acciones-iic/regimen-especial-diferimiento-tributacion.html
// 10 units of fund "Z" bought in three lots are transferred to fund "X" on 10/07/2025 at a NAV of
// €6,000: the €60,000 − €53,110 = €6,890 gain is not computed, and the new units keep the
// original dates and the €53,110 acquisition value.

import { describe, expect, it } from "vitest";

import { resolveFundTransfers } from "./fund-transfers.js";
import { simulateSale, walkLots, type TradeLot } from "./plusvalias.js";
import { computeWashSales } from "./wash-sale.js";

/** Short lot builder: tests only set what they care about. */
function lot(overrides: Partial<TradeLot> & Pick<TradeLot, "id">): TradeLot {
  return { kind: "buy", quantity: 1, price: 100, fees: 0, tradedAt: "2024-01-01", ...overrides };
}

/** Fund "Z" of the AEAT example: 3 + 3 + 4 units, acquisition value 12,810 + 14,700 + 25,600 = €53,110. */
const FUND_Z_PURCHASES: TradeLot[] = [
  lot({ id: "z1", quantity: 3, price: 4270, tradedAt: "1998-04-02" }),
  lot({ id: "z2", quantity: 3, price: 4900, tradedAt: "2000-02-03" }),
  lot({ id: "z3", quantity: 4, price: 6400, tradedAt: "2004-06-05" }),
];

describe("walkLots — fund transfer out (traspaso)", () => {
  it("consumes the oldest lots by FIFO without realising a gain (AEAT Manual 2025 example)", () => {
    const walk = walkLots([
      ...FUND_Z_PURCHASES,
      lot({ id: "out", kind: "transfer_out", transferId: "t1", quantity: 10, price: 0, tradedAt: "2025-07-10" }),
    ]);

    // No sale: the €6,890 deferred gain is not computed in 2025.
    expect(walk.sales).toEqual([]);
    // The 10 units leave fund Z: nothing stays open.
    expect(walk.open).toEqual([]);
    // The pieces that leave, oldest first, with their own date and price (3 + 3 + 4 = 10 units).
    expect(walk.transfers).toEqual([
      {
        lotId: "out",
        transferId: "t1",
        tradedAt: "2025-07-10",
        quantity: 10,
        matched: [
          { lotId: "z1", tradedAt: "1998-04-02", quantity: 3, price: 4270, feesPerUnit: 0 },
          { lotId: "z2", tradedAt: "2000-02-03", quantity: 3, price: 4900, feesPerUnit: 0 },
          { lotId: "z3", tradedAt: "2004-06-05", quantity: 4, price: 6400, feesPerUnit: 0 },
        ],
      },
    ]);
  });
});

/**
 * The AEAT transfer, with fund "X" priced at €120 per unit: the €60,000 transferred buys
 * 60,000 / 120 = 500 units of X. The €120 price and the later sales are DERIVED here, by hand:
 * the manual's example stops at the transfer (€53,110 kept, €6,890 not computed).
 */
const AEAT_OUT = lot({
  id: "out",
  kind: "transfer_out",
  transferId: "t1",
  quantity: 10,
  price: 0,
  tradedAt: "2025-07-10",
});
const AEAT_IN = lot({
  id: "in",
  kind: "transfer_in",
  transferId: "t1",
  quantity: 500,
  price: 0,
  tradedAt: "2025-07-10",
});

describe("resolveFundTransfers", () => {
  it("gives the destination units the acquisition value and dates of the source units (AEAT Manual 2025)", () => {
    const inherited = resolveFundTransfers([[...FUND_Z_PURCHASES, AEAT_OUT], [AEAT_IN]]);

    // Each source piece becomes 500 × its share of the 10 units, at the same total cost:
    //   z1: 500 × 3/10 = 150 units, 12,810 / 150 = €85.40 per unit
    //   z2: 500 × 3/10 = 150 units, 14,700 / 150 = €98.00 per unit
    //   z3: 500 × 4/10 = 200 units, 25,600 / 200 = €128.00 per unit
    // Total: 150 × 85.40 + 150 × 98 + 200 × 128 = 12,810 + 14,700 + 25,600 = €53,110.
    expect(inherited.get("t1")).toEqual([
      { lotId: "in:z1", tradedAt: "1998-04-02", quantity: 150, price: 85.4, feesPerUnit: 0 },
      { lotId: "in:z2", tradedAt: "2000-02-03", quantity: 150, price: 98, feesPerUnit: 0 },
      { lotId: "in:z3", tradedAt: "2004-06-05", quantity: 200, price: 128, feesPerUnit: 0 },
    ]);
  });

  it("a later sale of the destination fund computes its gain against the inherited cost", () => {
    const fundX = [AEAT_IN, lot({ id: "sell", kind: "sell", quantity: 200, price: 130, tradedAt: "2026-03-01" })];
    const inherited = resolveFundTransfers([[...FUND_Z_PURCHASES, AEAT_OUT], fundX]);

    const { sales } = walkLots(fundX, { inherited });

    // FIFO by the inherited dates: 150 units of the 1998 piece + 50 of the 2000 piece.
    //   acquisition = 150 × 85.40 + 50 × 98 = 12,810 + 4,900 = €17,710
    //   transfer    = 200 × 130 = €26,000
    //   gain        = 26,000 − 17,710 = €8,290
    const sale = sales[0];
    expect(sale?.matched.map((m) => [m.lotId, m.tradedAt, m.quantity])).toEqual([
      ["in:z1", "1998-04-02", 150],
      ["in:z2", "2000-02-03", 50],
    ]);
    expect(sale?.acquisitionValue).toBeCloseTo(17_710, 6);
    expect(sale?.transferValue).toBeCloseTo(26_000, 6);
    expect(sale?.gain).toBeCloseTo(8_290, 6);
  });
});

describe("resolveFundTransfers — fees", () => {
  it("adds the transfer fees to the acquisition value of the units received (art. 35.1.b LIRPF)", () => {
    // Interpretation (no DGT ruling found on transfer fees): the fee is a cost inherent to
    // acquiring the new units, so it raises their acquisition value, spread per unit received.
    const inLeg = { ...AEAT_IN, fees: 30 };
    const fundX = [inLeg, lot({ id: "sell", kind: "sell", quantity: 200, price: 130, tradedAt: "2026-03-01" })];
    const inherited = resolveFundTransfers([[...FUND_Z_PURCHASES, AEAT_OUT], fundX]);

    // €30 over 500 units = €0.06 per unit on every piece; total 53,110 + 30 = €53,140.
    const pieces = inherited.get("t1") ?? [];
    expect(pieces.map((p) => p.feesPerUnit)).toEqual([0.06, 0.06, 0.06]);
    const total = pieces.reduce((sum, p) => sum + p.quantity * (p.price + p.feesPerUnit), 0);
    expect(total).toBeCloseTo(53_140, 6);

    // The later sale of 200 units: acquisition 17,710 + 200 × 0.06 = €17,722; gain 26,000 − 17,722 = €8,278.
    const sale = walkLots(fundX, { inherited }).sales[0];
    expect(sale?.acquisitionValue).toBeCloseTo(17_722, 6);
    expect(sale?.gain).toBeCloseTo(8_278, 6);
  });
});

/** Walks every security with the transfers resolved across all of them. */
function walkAll(...securities: TradeLot[][]) {
  const inherited = resolveFundTransfers(securities);
  return securities.map((lots) => walkLots(lots, { inherited }));
}

const out = (id: string, transferId: string, quantity: number, tradedAt: string) =>
  lot({ id, kind: "transfer_out", transferId, quantity, price: 0, tradedAt });
const into = (id: string, transferId: string, quantity: number, tradedAt: string) =>
  lot({ id, kind: "transfer_in", transferId, quantity, price: 0, tradedAt });

describe("fund transfers — edge cases", () => {
  it("a partial transfer splits a lot by FIFO and the source keeps the rest", () => {
    // Source: a = 10 @ 10 (2020), b = 10 @ 20 (2021). 15 units leave for 30 units of the destination.
    const [source, destination] = walkAll(
      [
        lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }),
        lot({ id: "b", quantity: 10, price: 20, tradedAt: "2021-01-01" }),
        out("o", "t", 15, "2022-01-01"),
      ],
      [into("i", "t", 30, "2022-01-01")],
    );

    // Source keeps 5 units of b (10 − 5 taken).
    expect(source?.open.map((o) => [o.lotId, o.quantity, o.price])).toEqual([["b", 5, 20]]);
    // a: 10 units → 30 × 10/15 = 20 units, cost 10 × 10 = 100 → 5 per unit.
    // b: 5 units  → 30 × 5/15  = 10 units, cost 5 × 20 = 100 → 10 per unit.
    expect(destination?.open.map((o) => [o.lotId, o.tradedAt, o.quantity, o.price])).toEqual([
      ["i:a", "2020-01-01", 20, 5],
      ["i:b", "2021-01-01", 10, 10],
    ]);
  });

  it("transferring every unit empties the source and the destination receives all the cost", () => {
    const [source, destination] = walkAll(
      [lot({ id: "a", quantity: 7, price: 30, tradedAt: "2020-01-01" }), out("o", "t", 7, "2021-01-01")],
      [into("i", "t", 70, "2021-01-01")],
    );

    expect(source?.open).toEqual([]);
    expect(source?.sales).toEqual([]);
    // 7 × 30 = 210 over 70 units = 3 per unit.
    expect(destination?.open.map((o) => [o.quantity, o.price])).toEqual([[70, 3]]);
  });

  it("a later partial sale of the source matches the units that did not leave", () => {
    const [source] = walkAll(
      [
        lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }),
        lot({ id: "b", quantity: 10, price: 20, tradedAt: "2021-01-01" }),
        out("o", "t", 10, "2022-01-01"),
        lot({ id: "s", kind: "sell", quantity: 5, price: 30, tradedAt: "2023-01-01" }),
      ],
      [into("i", "t", 10, "2022-01-01")],
    );

    // The transfer took all of a; the sale matches b: 5 × 30 − 5 × 20 = 150 − 100 = 50.
    expect(source?.sales.map((s) => [s.matched.map((m) => m.lotId), s.gain])).toEqual([[["b"], 50]]);
  });

  it("a destination sale before the transfer cannot use the inherited units, a later one uses them first", () => {
    const [, destination] = walkAll(
      [lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }), out("o", "t", 10, "2025-01-01")],
      [
        lot({ id: "d", quantity: 10, price: 50, tradedAt: "2023-01-01" }),
        lot({ id: "s1", kind: "sell", quantity: 5, price: 60, tradedAt: "2024-01-01" }),
        into("i", "t", 10, "2025-01-01"),
        lot({ id: "s2", kind: "sell", quantity: 10, price: 60, tradedAt: "2026-01-01" }),
      ],
    );

    const [first, second] = destination?.sales ?? [];
    // 2024: only d exists → 5 × 60 − 5 × 50 = 50.
    expect(first?.matched.map((m) => m.lotId)).toEqual(["d"]);
    expect(first?.gain).toBe(50);
    // 2026: the inherited 2020 units are older than d → 10 × 60 − 10 × 10 = 500.
    expect(second?.matched.map((m) => [m.lotId, m.tradedAt])).toEqual([["i:a", "2020-01-01"]]);
    expect(second?.gain).toBe(500);
  });

  it("same-day source lots leave in createdAt order", () => {
    const [, destination] = walkAll(
      [
        lot({ id: "y", quantity: 1, price: 20, tradedAt: "2020-01-01", createdAt: "2020-01-01T10:00:00.000Z" }),
        lot({ id: "x", quantity: 1, price: 10, tradedAt: "2020-01-01", createdAt: "2020-01-01T09:00:00.000Z" }),
        out("o", "t", 1, "2021-01-01"),
      ],
      [into("i", "t", 1, "2021-01-01")],
    );

    // x was created first: it is the one that leaves.
    expect(destination?.open.map((o) => [o.lotId, o.price])).toEqual([["i:x", 10]]);
  });

  it("ignores legs with zero units", () => {
    const [source, destination] = walkAll(
      [lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }), out("o", "t", 0, "2021-01-01")],
      [into("i", "t", 0, "2021-01-01")],
    );

    expect(source?.transfers).toEqual([]);
    expect(source?.open.map((o) => o.quantity)).toEqual([10]);
    expect(destination?.open).toEqual([]);
  });

  it("follows a chain of transfers A → B → C", () => {
    const [, , c] = walkAll(
      [lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }), out("oa", "t1", 10, "2021-01-01")],
      [into("ib", "t1", 20, "2021-01-01"), out("ob", "t2", 20, "2022-01-01")],
      [into("ic", "t2", 5, "2022-01-01")],
    );

    // 10 × 10 = 100 travels unchanged: 5 units of C at 100 / 5 = 20, still dated 2020.
    expect(c?.open.map((o) => [o.lotId, o.tradedAt, o.quantity, o.price])).toEqual([["ic:ib:a", "2020-01-01", 5, 20]]);
  });

  it("follows a round trip A → B → A", () => {
    const [a] = walkAll(
      [
        lot({ id: "a1", quantity: 10, price: 10, tradedAt: "2020-01-01" }),
        out("oa", "t1", 10, "2021-01-01"),
        lot({ id: "a2", quantity: 10, price: 30, tradedAt: "2021-06-01" }),
        into("ia", "t2", 10, "2022-01-01"),
        lot({ id: "s", kind: "sell", quantity: 10, price: 40, tradedAt: "2023-01-01" }),
      ],
      [into("ib", "t1", 10, "2021-01-01"), out("ob", "t2", 10, "2022-01-01")],
    );

    // The units back in A keep the 2020 date and cost, so the sale takes them before a2:
    // 10 × 40 − 10 × 10 = 300.
    expect(a?.sales.map((s) => [s.matched.map((m) => m.lotId), s.gain])).toEqual([[["ia:ib:a1"], 300]]);
    expect(a?.open.map((o) => o.lotId)).toEqual(["a2"]);
  });

  it("shares the units received among the pieces without losing any to rounding", () => {
    const [, destination] = walkAll(
      [
        lot({ id: "a", quantity: 1, price: 10, tradedAt: "2020-01-01" }),
        lot({ id: "b", quantity: 1, price: 10, tradedAt: "2020-02-01" }),
        lot({ id: "c", quantity: 1, price: 10, tradedAt: "2020-03-01" }),
        out("o", "t", 3, "2021-01-01"),
      ],
      [into("i", "t", 100, "2021-01-01")],
    );

    // 100 / 3 = 33.333… each; the last piece takes the remainder.
    const units = destination?.open.reduce((sum, o) => sum + o.quantity, 0);
    expect(units).toBeCloseTo(100, 12);
  });
});

describe("fund transfers and the two-month rule", () => {
  it("units received in a transfer count as an acquisition on the transfer date (interpretation)", () => {
    // INTERPRETATION, pending the tax adviser: art. 33.5.f LIRPF asks whether homogeneous units
    // were acquired in the two months around a loss. In a traspaso, units of the destination are
    // in fact subscribed then, even if art. 94.1.a keeps their original date for the gain. No DGT
    // ruling either way: the conservative reading (the loss is deferred) is applied.
    const fundX = [
      lot({ id: "b", quantity: 10, price: 100, tradedAt: "2024-01-01" }),
      lot({ id: "s", kind: "sell", quantity: 10, price: 80, tradedAt: "2025-07-01" }),
      into("i", "t", 10, "2025-07-10"),
    ];
    const securities = [
      [lot({ id: "a", quantity: 10, price: 50, tradedAt: "2020-01-01" }), out("o", "t", 10, "2025-07-10")],
      fundX,
    ];
    const inherited = resolveFundTransfers(securities);
    const walk = walkLots(fundX, { trackOpenLots: true, inherited });

    // Loss 10 × 80 − 10 × 100 = −200; the 10 units received 9 days later block all of it.
    const effect = computeWashSales(fundX, walk, { inherited }).get("s");
    expect(effect?.deferredLoss).toBe(-200);
    expect(effect?.deferredQuantity).toBe(10);
  });
});

describe("simulateSale — destination of a fund transfer", () => {
  // The API stores the carried cost on the in-leg: 53,110 / 500 = €106.22 per unit.
  const inLeg = { ...AEAT_IN, price: 106.22 };

  it("simulates against the inherited pieces when it has them", () => {
    const inherited = resolveFundTransfers([[...FUND_Z_PURCHASES, AEAT_OUT], [inLeg]]);
    const simulation = simulateSale({ lots: [inLeg], quantity: 200, price: 130, inherited });

    // Same as the recorded sale: 26,000 − (150 × 85.40 + 50 × 98) = 26,000 − 17,710 = 8,290.
    expect(simulation?.gain).toBeCloseTo(8_290, 6);
    expect(simulation?.matched.map((m) => m.tradedAt)).toEqual(["1998-04-02", "2000-02-03"]);
  });

  it("without the source history, falls back to the carried average cost on the transfer date", () => {
    const simulation = simulateSale({ lots: [inLeg], quantity: 200, price: 130 });

    // 26,000 − 200 × 106.22 = 26,000 − 21,244 = 4,756.
    expect(simulation?.gain).toBeCloseTo(4_756, 6);
  });
});

describe("fund transfers — inconsistent histories never make units or cost vanish", () => {
  it("an out-leg with nothing to take still gives the destination its units, at the in-leg's own cost", () => {
    // The source holds nothing: the 10 units received fall back to a purchase at 50 (the cost the
    // API carried) on the transfer date, and a later sale of them is still in the report.
    const [, destination] = walkAll(
      [out("o", "t", 10, "2025-01-01")],
      [
        { ...into("i", "t", 10, "2025-01-01"), price: 50 },
        lot({ id: "s", kind: "sell", quantity: 10, price: 60, tradedAt: "2026-01-01" }),
      ],
    );

    // 10 × 60 − 10 × 50 = 100.
    expect(destination?.sales.map((s) => [s.quantity, s.gain])).toEqual([[10, 100]]);
  });

  it("an oversized out-leg inherits what it matched and the rest enters at the in-leg's cost", () => {
    // Source has 10 @ 10; the out-leg asks for 20 and 20 units come in at a carried 5, fees 10.
    // Matched: 10 source units → 20 × 10/20 = 10 units costing 100 (dated 2020).
    // Unmatched: the other 10 units at 5 = 50, dated on the transfer. Fees 10 over 20 units = 0.5 each.
    const [, destination] = walkAll(
      [lot({ id: "a", quantity: 10, price: 10, tradedAt: "2020-01-01" }), out("o", "t", 20, "2025-01-01")],
      [{ ...into("i", "t", 20, "2025-01-01"), price: 5, fees: 10 }],
    );

    const open = destination?.open ?? [];
    expect(open.reduce((sum, l) => sum + l.quantity, 0)).toBeCloseTo(20, 12);
    // 100 + 50 + 10 = 160.
    expect(open.reduce((sum, l) => sum + l.quantity * (l.price + l.feesPerUnit), 0)).toBeCloseTo(160, 9);
    expect(open.map((l) => l.tradedAt)).toEqual(["2020-01-01", "2025-01-01"]);
  });

  it("adds the out-leg's fees to the units received, like the in-leg's", () => {
    // 10 @ 100 = 1,000 + a fee of 15 recorded on the out-leg = 1,015.
    const [, destination] = walkAll(
      [
        lot({ id: "a", quantity: 10, price: 100, tradedAt: "2020-01-01" }),
        { ...out("o", "t", 10, "2025-01-01"), fees: 15 },
      ],
      [into("i", "t", 10, "2025-01-01")],
    );

    expect(destination?.open.reduce((sum, l) => sum + l.quantity * (l.price + l.feesPerUnit), 0)).toBeCloseTo(1015, 9);
  });

  it("keeps the cost of a piece too small to show", () => {
    // 4e-10 units received (below the display tolerance) still carry the 10 × 50 = 500 of cost.
    const [, destination] = walkAll(
      [lot({ id: "a", quantity: 10, price: 50, tradedAt: "2020-01-01" }), out("o", "t", 10, "2025-01-01")],
      [into("i", "t", 4e-10, "2025-01-01")],
    );

    expect(destination?.open.reduce((sum, l) => sum + l.quantity * (l.price + l.feesPerUnit), 0)).toBeCloseTo(500, 6);
  });

  it("ignores the inheritance of an in-leg dated before its out-leg (the units would exist twice)", () => {
    // The in-leg on 2025-01-01 cannot inherit units that only leave on 2025-01-03: it is a
    // purchase at its own price (20) instead.
    const [, destination] = walkAll(
      [lot({ id: "a", quantity: 10, price: 50, tradedAt: "2020-01-01" }), out("o", "t", 10, "2025-01-03")],
      [{ ...into("i", "t", 10, "2025-01-01"), price: 20 }],
    );

    expect(destination?.open.map((l) => [l.lotId, l.tradedAt, l.price])).toEqual([["i", "2025-01-01", 20]]);
  });

  it("does not move cost between funds in different currencies", () => {
    // EUR 1,000 must not become USD 1,000: the in-leg falls back to its own price.
    const source = [
      lot({ id: "a", quantity: 10, price: 100, tradedAt: "2020-01-01" }),
      out("o", "t", 10, "2025-01-01"),
    ];
    const destination = [{ ...into("i", "t", 10, "2025-01-01"), price: 110 }];

    const inherited = resolveFundTransfers([source, destination], ["EUR", "USD"]);

    expect(inherited.has("t")).toBe(false);
    expect(walkLots(destination, { inherited }).open.map((l) => [l.lotId, l.price])).toEqual([["i", 110]]);
  });
});
