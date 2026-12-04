// DEGIRO "Transactions" export (Inbox → Transactions → CSV). The layout is not documented by
// DEGIRO; these are the public examples it was checked against (fixtures here are SYNTHETIC: made-up
// products, ISINs, ids and amounts with the same columns and formats):
// - Spanish header (18 columns, trailing unnamed one), comma decimals, signed quantity:
//   https://github.com/hugosanz28/ML_finance/blob/main/docs/degiro_input_contract.md (validated
//   against real exports, 2026-04-12) and its synthetic export
//   https://github.com/hugosanz28/ML_finance/blob/main/demo/synthetic_degiro_exports/incoming/transactions_2026-01-15_2026-04-30.csv;
//   https://github.com/GeiserX/DeclaRenta/blob/main/tests/fixtures/degiro-transactions-v2-sample.csv
//   (a sell with negative quantity and positive values; the order id in the trailing column);
//   https://github.com/sleousis/Stonks/blob/main/tests/fixtures/degiro/transactions_es.csv
// - English header (17 columns), byte for byte from real exports of 2026-11-12:
//   https://github.com/Elmata2/LaVega/blob/master/docs/investing/DEGIRO.md; a sell row:
//   https://github.com/cgeosoft/portfolio/blob/main/modules/gui/src/components/portfolio/__fixtures__/brokers/degiro-transactions-en.csv;
//   18 columns with dot decimals:
//   https://github.com/ish-cs/degiro-tracker/blob/main/fixtures/Transactions.real-degiro.csv

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DegiroParseError, parseDegiroCsv, type DegiroParseErrorCode } from "./degiro.js";

const ES_FIXTURE = readFileSync(resolve(import.meta.dirname, "fixtures/degiro-transactions-es.synthetic.csv"), "utf8");
const EN_FIXTURE = readFileSync(resolve(import.meta.dirname, "fixtures/degiro-transactions-en.synthetic.csv"), "utf8");

const EN_HEADER =
  "Date,Time,Product,ISIN,Reference exchange,Venue,Quantity,Price,,Local value,,Value EUR,Exchange rate,AutoFX Fee,Transaction and/or third party fees EUR,Total EUR,Order ID";

/** An English export with the given data rows. */
const en = (...rows: string[]) => [EN_HEADER, ...rows].join("\n") + "\n";

/** A valid EUR buy: 2 × 10.00 = 20.00, 1.00 of fees. */
const EUR_BUY = `02-01-2024,09:00,EXAMPLE FUND,ZZ0000000009,EAM,XAMS,2,"10,0000",EUR,"-20,00",EUR,"-20,00",,"0,00","-1,00","-21,00",aaaaaaaa-0000-4000-8000-000000000001`;

function parseError(text: string): { code: DegiroParseErrorCode; line: number | null } {
  try {
    parseDegiroCsv(text);
  } catch (error) {
    expect(error).toBeInstanceOf(DegiroParseError);
    const { code, line } = error as DegiroParseError;
    return { code, line };
  }
  throw new Error("expected a DegiroParseError");
}

describe("parseDegiroCsv — the synthetic exports", () => {
  it("reads the Spanish export: buys and sells, oldest first, fees in the instrument's currency", () => {
    const { trades, income, skipped, warnings } = parseDegiroCsv(ES_FIXTURE);

    expect(income).toEqual([]);
    expect(skipped).toEqual([]);
    expect(warnings).toEqual([]);
    // The ids are checked on their own below.
    expect(trades.map((trade) => ({ ...trade, externalId: undefined }))).toEqual([
      // Two fills of one order in the same minute: the file is newest first, so the lower one
      // (line 5) is the older and goes first.
      {
        isin: "ZZ0000000002",
        name: "EXAMPLE WORLD UCITS ETF",
        assetClass: null,
        currency: "EUR",
        kind: "buy",
        quantity: "2",
        price: "120.5",
        fees: "0",
        tradedAt: "2024-01-15",
        executedAt: "2024-01-15T10:31:00.000000Z",
      },
      {
        isin: "ZZ0000000002",
        name: "EXAMPLE WORLD UCITS ETF",
        assetClass: null,
        currency: "EUR",
        kind: "buy",
        quantity: "3",
        price: "120.5",
        fees: "1",
        tradedAt: "2024-01-15",
        executedAt: "2024-01-15T10:31:00.000000Z",
      },
      // USD: fees are in EUR and the rate is USD per EUR (1,000.00 / 1.09 = 917.43, the EUR value),
      // so (2.29 + 1.00) × 1.09 = 3.29 × 1.09 = 3.5861 USD.
      {
        isin: "ZZ0000000001",
        name: "EXAMPLE TECH CORP",
        assetClass: null,
        currency: "USD",
        kind: "buy",
        quantity: "10",
        price: "100",
        fees: "3.5861",
        tradedAt: "2024-10-03",
        executedAt: "2024-10-03T17:19:00.000000Z",
      },
      // Sell: negative quantity. Fees (1.38 + 1.00) × 1.09 = 2.38 × 1.09 = 2.5942 USD.
      {
        isin: "ZZ0000000001",
        name: "EXAMPLE TECH CORP",
        assetClass: null,
        currency: "USD",
        kind: "sell",
        quantity: "5",
        price: "120",
        fees: "2.5942",
        tradedAt: "2025-01-17",
        executedAt: "2025-01-17T15:30:00.000000Z",
      },
    ]);
  });

  it("reads the English export to the same trades and ids", () => {
    expect(parseDegiroCsv(EN_FIXTURE)).toEqual(parseDegiroCsv(ES_FIXTURE));
  });

  it("reads dot decimals and an 18th column with the order id", () => {
    const dot = [
      `${EN_HEADER},`,
      `10-06-2026,16:08,EXAMPLE ENERGY,ZZ0000000003,NDQ,XNAS,4,244.0000,USD,-976.00,USD,-844.00,1.1564,-2.11,-2.00,-848.11,,tx-001`,
    ].join("\n");

    const [trade] = parseDegiroCsv(dot).trades;
    // (2.11 + 2.00) × 1.1564 = 4.11 × 1.1564 = 4.752804 USD.
    expect(trade).toMatchObject({ kind: "buy", quantity: "4", price: "244", fees: "4.752804", currency: "USD" });
    expect(trade?.externalId.startsWith("tx-001:")).toBe(true);
  });
});

describe("parseDegiroCsv — idempotency keys", () => {
  it("gives every row a distinct id, the same on every parse", () => {
    const ids = parseDegiroCsv(ES_FIXTURE).trades.map((t) => t.externalId);

    expect(new Set(ids).size).toBe(ids.length);
    expect(parseDegiroCsv(ES_FIXTURE).trades.map((t) => t.externalId)).toEqual(ids);
    expect(ids.every((id) => id.length <= 90)).toBe(true);
  });

  it("keeps the ids of rows that also appear in an overlapping export", () => {
    const all = parseDegiroCsv(EN_FIXTURE).trades.map((t) => t.externalId);
    const lines = EN_FIXTURE.trim().split("\n");
    // A narrower export: only the two middle rows.
    const overlap = parseDegiroCsv([lines[0], lines[2], lines[3]].join("\n")).trades.map((t) => t.externalId);

    expect(all).toEqual(expect.arrayContaining(overlap));
  });

  it("tells apart two identical fills by their occurrence", () => {
    const { trades } = parseDegiroCsv(en(EUR_BUY, EUR_BUY));

    expect(trades).toHaveLength(2);
    expect(trades[0]?.externalId).not.toBe(trades[1]?.externalId);
  });
});

describe("parseDegiroCsv — rows that are not trades", () => {
  it("skips corporate-action rows (price 0 and no cash) with a reason", () => {
    const action = `05-05-2024,08:00,EXAMPLE RIGHTS,ZZ0000000004,MAD,XMAD,7,"0,0000",EUR,"0,00",EUR,"0,00",,"0,00","0,00","0,00",`;

    const { trades, skipped } = parseDegiroCsv(en(EUR_BUY, action));

    expect(trades).toHaveLength(1);
    expect(skipped).toEqual([{ line: 3, type: "", reason: "corporate_action" }]);
  });

  it("skips currencies the portfolio does not support", () => {
    const sek = `02-01-2024,09:00,EXAMPLE AB,ZZ0000000005,OMX,XSTO,10,"100,0000",SEK,"-1000,00",SEK,"-90,00","11,1111","-0,23","-1,00","-91,23",bbbbbbbb-0000-4000-8000-000000000002`;

    const { trades, skipped } = parseDegiroCsv(en(EUR_BUY, sek));

    expect(trades).toHaveLength(1);
    expect(skipped).toEqual([{ line: 3, type: "", reason: "unsupported_currency" }]);
  });
});

describe("parseDegiroCsv — files and rows it refuses", () => {
  it("refuses an empty file, a file without rows, a broken CSV and another header", () => {
    expect(parseError("").code).toBe("EMPTY_FILE");
    expect(parseError(`${EN_HEADER}\n`).code).toBe("EMPTY_FILE");
    expect(parseError(`${EN_HEADER}\n"unterminated`).code).toBe("MALFORMED_CSV");
    expect(parseError("Datum,Tijd,Product\n1,2,3\n").code).toBe("NOT_DEGIRO");
    // The account statement (Account.csv) is another DEGIRO export, not this one.
    expect(parseError("Date,Time,Value date,Product,ISIN,Description,FX,Change,,Balance,,Order Id\n").code).toBe(
      "NOT_DEGIRO",
    );
  });

  it.each([
    ["a date that does not exist", EUR_BUY.replace("02-01-2024", "31-02-2024")],
    ["a quantity that is not a number", EUR_BUY.replace(",2,", ",dos,")],
    ["a zero quantity with a price", EUR_BUY.replace(",2,", ",0,")],
    ["an invalid ISIN", EUR_BUY.replace("ZZ0000000009", "NOT-AN-ISIN")],
    ["a missing column", EUR_BUY.replace(",XAMS", "")],
    ["a price currency other than the value's", EUR_BUY.replace('"-20,00",EUR,"-20,00"', '"-20,00",USD,"-20,00"')],
    ["a positive fee", EUR_BUY.replace('"-1,00","-21,00"', '"1,00","-21,00"')],
    ["a buy that receives cash", EUR_BUY.replace('"-20,00",EUR,"-20,00"', '"20,00",EUR,"20,00"')],
    ["a value that is not quantity × price (e.g. a bond quoted in %)", EUR_BUY.replace('"-20,00",EUR', '"-0,20",EUR')],
    [
      "a foreign-currency row without its exchange rate",
      `03-10-2024,17:19,EXAMPLE TECH CORP,ZZ0000000001,NDQ,XNAS,10,"100,0000",USD,"-1000,00",USD,"-917,43",,"-2,29","-1,00","-920,72",x`,
    ],
    [
      "an exchange rate in the other direction (EUR per USD)",
      `03-10-2024,17:19,EXAMPLE TECH CORP,ZZ0000000001,NDQ,XNAS,10,"100,0000",USD,"-1000,00",USD,"-917,43","0,9174","-2,29","-1,00","-920,72",x`,
    ],
  ])("refuses the whole file on %s, naming the line", (_case, bad) => {
    expect(parseError(en(EUR_BUY, bad))).toEqual({ code: "INVALID_ROW", line: 3 });
  });

  it("refuses a file that mixes decimal commas and points (a point could be a thousands separator)", () => {
    const dotRow = EUR_BUY.replace('"10,0000"', "10.0000");
    expect(parseError(en(EUR_BUY, dotRow))).toEqual({ code: "INVALID_ROW", line: 3 });
  });

  it("refuses an ISIN traded in two currencies in the same file", () => {
    const usd = EUR_BUY.replaceAll("EUR", "USD").replace(',,"0,00"', ',"1,0000","0,00"');
    expect(parseError(en(EUR_BUY, usd))).toEqual({ code: "MIXED_CURRENCY", line: 3 });
  });
});
