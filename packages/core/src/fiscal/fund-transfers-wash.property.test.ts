// Conservation of two-month-rule losses across fund transfers (from the second review's
// `conserve.mjs`): random histories over three EUR funds with buys, sells (often at a loss),
// partial and full transfers, chains and round trips in short windows, then every fund liquidated
// far from any purchase. For every loss sale, what it deferred is integrated somewhere, exactly once.

import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import type { TradeLot } from "./plusvalias.js";
import { buildRealisedGainsReport, type RealisedGainsPosition } from "./realised-gains.js";

const FUNDS = ["F0", "F1", "F2"] as const;
const dayOf = (n: number) => new Date(Date.UTC(2020, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

const event = fc.record({
  // Often the same day, so repurchases and transfers land inside two-month windows.
  gap: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 40 })),
  fund: fc.integer({ min: 0, max: 2 }),
  // Integers, not doubles: fast-check biases doubles towards their bounds.
  action: fc.integer({ min: 0, max: 9 }),
  share: fc.integer({ min: 1, max: 9 }),
  all: fc.boolean(),
  quantity: fc.integer({ min: 1, max: 50 }),
  price: fc.integer({ min: 5, max: 100 }),
  ratio: fc.integer({ min: 2, max: 32 }),
  to: fc.integer({ min: 0, max: 1 }),
});

type Event = typeof event extends fc.Arbitrary<infer T> ? T : never;

/** Builds the history as the API would store it, liquidating every fund 200 days after the last event. */
function history(events: readonly Event[]) {
  const units = [0, 0, 0];
  const lots: TradeLot[][] = [[], [], []];
  let day = 0;
  let ms = 0;
  const createdAt = () => new Date(Date.UTC(2030, 0, 1) + (ms += 10)).toISOString();
  const round = (n: number) => Math.round(n * 1000) / 1000;
  for (const [i, e] of events.entries()) {
    day += e.gap;
    const tradedAt = dayOf(day);
    const f = e.fund;
    const held = units[f] ?? 0;
    if (e.action < 4 || held < 1e-6) {
      lots[f]?.push({
        id: `b${i}`,
        kind: "buy",
        quantity: e.quantity,
        price: e.price,
        fees: 0,
        tradedAt,
        createdAt: createdAt(),
      });
      units[f] = held + e.quantity;
    } else if (e.action < 7) {
      const q = e.all ? held : round((held * e.share) / 10);
      if (q <= 0) continue;
      lots[f]?.push({
        id: `s${i}`,
        kind: "sell",
        quantity: q,
        price: e.price,
        fees: 0,
        tradedAt,
        createdAt: createdAt(),
      });
      units[f] = held - q;
    } else {
      const to = [0, 1, 2].filter((x) => x !== f)[e.to] ?? 0;
      const q = e.all ? held : round((held * e.share) / 10);
      const received = round((q * e.ratio) / 10);
      if (q <= 0 || received <= 0) continue;
      const out = createdAt();
      lots[f]?.push({
        id: `o${i}`,
        kind: "transfer_out",
        transferId: `t${i}`,
        quantity: q,
        price: 50,
        fees: 0,
        tradedAt,
        createdAt: out,
      });
      lots[to]?.push({
        id: `i${i}`,
        kind: "transfer_in",
        transferId: `t${i}`,
        quantity: received,
        price: 50,
        fees: 0,
        tradedAt,
        createdAt: new Date(Date.parse(out) + 1).toISOString(),
      });
      units[f] = held - q;
      units[to] = (units[to] ?? 0) + received;
    }
  }
  day += 200;
  for (const [f, left] of units.entries()) {
    if (left > 1e-9) {
      lots[f]?.push({
        id: `liq${f}`,
        kind: "sell",
        quantity: left,
        price: 30,
        fees: 0,
        tradedAt: dayOf(day),
        createdAt: createdAt(),
      });
    }
  }
  return FUNDS.map((id, f): RealisedGainsPosition => ({
    id,
    ticker: id,
    name: null,
    currency: "EUR",
    lots: lots[f] ?? [],
  }));
}

describe("two-month rule across fund transfers — properties", () => {
  it("integrates every deferred loss exactly once, in whichever fund the units end up", () => {
    fc.assert(
      fc.property(fc.array(event, { minLength: 4, maxLength: 25 }), (events) => {
        const report = buildRealisedGainsReport(history(events), {});
        const deferred = new Map<string, number>();
        const integrated = new Map<string, number>();
        for (const year of report.years) {
          for (const sale of year.sales) {
            if (sale.deferredLoss) deferred.set(sale.lotId, (deferred.get(sale.lotId) ?? 0) + sale.deferredLoss);
            for (const part of sale.integratedFrom) {
              integrated.set(part.fromSaleId, (integrated.get(part.fromSaleId) ?? 0) + part.loss);
            }
          }
        }
        return [...new Set([...deferred.keys(), ...integrated.keys()])].every((id) => {
          const a = deferred.get(id) ?? 0;
          const b = integrated.get(id) ?? 0;
          return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));
        });
      }),
      // More runs than the default: a deferral that a transfer then carries needs a loss, a
      // repurchase in the window and a transfer of those units, in that order.
      { ...PROPERTY_PARAMS, numRuns: 1000 },
    );
  });
});
