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

import { walkLots, type TradeLot } from "./plusvalias.js";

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
