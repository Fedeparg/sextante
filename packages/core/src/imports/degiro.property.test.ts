import fc from "fast-check";
import { describe, it } from "vitest";

import { PROPERTY_PARAMS } from "../test-support/property-config.js";
import { DEGIRO_HEADER_EN, parseDegiroCsv } from "./degiro.js";

/** Synthetic EUR rows: a few ISINs, orders and minutes, so fills often repeat exactly. */
const rows = fc.array(
  fc.record({
    day: fc.integer({ min: 1, max: 28 }),
    minute: fc.integer({ min: 0, max: 2 }),
    isin: fc.constantFrom("ZZ0000000001", "ZZ0000000002"),
    order: fc.constantFrom("o-1", "o-2", ""),
    quantity: fc.integer({ min: -5, max: 5 }).filter((q) => q !== 0),
    cents: fc.integer({ min: 1, max: 99_999 }),
  }),
  { minLength: 1, maxLength: 25 },
);

function line(row: { day: number; minute: number; isin: string; order: string; quantity: number; cents: number }) {
  const price = row.cents / 100;
  const value = (row.quantity > 0 ? -1 : 1) * Math.abs(row.quantity) * price;
  const money = (n: number) => `"${n.toFixed(2).replace(".", ",")}"`;
  return [
    `${String(row.day).padStart(2, "0")}-03-2025`,
    `10:0${row.minute}`,
    "EXAMPLE",
    row.isin,
    "EAM",
    "XAMS",
    String(row.quantity),
    `"${price.toFixed(4).replace(".", ",")}"`,
    "EUR",
    money(value),
    "EUR",
    money(value),
    "",
    '"0,00"',
    '"0,00"',
    money(value),
    row.order,
  ].join(",");
}

const file = (lines: readonly string[]) => [DEGIRO_HEADER_EN.join(","), ...lines].join("\n");
const ids = (lines: readonly string[]) => parseDegiroCsv(file(lines)).trades.map((t) => t.externalId);

describe("parseDegiroCsv — idempotency properties", () => {
  it("every row gets a distinct id, and parsing again gives the same ids", () => {
    fc.assert(
      fc.property(rows, (generated) => {
        const lines = generated.map(line);
        const first = ids(lines);
        return new Set(first).size === lines.length && JSON.stringify(ids(lines)) === JSON.stringify(first);
      }),
      PROPERTY_PARAMS,
    );
  });

  it("an export of a narrower date range only yields ids the full export already has", () => {
    fc.assert(
      fc.property(rows, fc.integer({ min: 1, max: 28 }), (generated, cut) => {
        // A narrower export keeps whole days (DEGIRO exports by date range), newest first.
        const ordered = [...generated].sort((a, b) => b.day - a.day || b.minute - a.minute);
        const full = new Set(ids(ordered.map(line)));
        const narrower = ordered.filter((row) => row.day >= cut).map(line);
        return narrower.length === 0 || ids(narrower).every((id) => full.has(id));
      }),
      PROPERTY_PARAMS,
    );
  });
});
