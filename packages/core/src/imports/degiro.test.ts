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

describe("parseDegiroCsv — instruments it cannot import are blocked whole, never in part", () => {
  // Dropping one row of an instrument would leave its FIFO history incomplete: every trade of that
  // ISIN is left out and the instrument is reported with the reason and the first line.
  const OTHER_BUY = `02-01-2024,09:00,OTHER FUND,ZZ0000000008,EAM,XAMS,1,"10,0000",EUR,"-10,00",EUR,"-10,00",,"0,00","0,00","-10,00",o-8`;

  it("skips a corporate-event row with no quantity and blocks an instrument with one that has units", () => {
    const noUnits = `05-05-2024,08:00,EXAMPLE FUND,ZZ0000000009,MAD,XMAD,,"0,0000",EUR,"0,00",EUR,"0,00",,"0,00","0,00","0,00",`;
    const withUnits = `05-05-2024,08:00,EXAMPLE RIGHTS,ZZ0000000008,MAD,XMAD,7,"0,0000",EUR,"0,00",EUR,"0,00",,"0,00","0,00","0,00",`;

    const { trades, skipped, blocked } = parseDegiroCsv(en(EUR_BUY, noUnits, OTHER_BUY, withUnits));

    expect(trades.map((t) => t.isin)).toEqual(["ZZ0000000009"]);
    expect(skipped).toEqual([{ line: 3, type: "", reason: "corporate_action" }]);
    expect(blocked).toEqual([
      { isin: "ZZ0000000008", name: "OTHER FUND", currency: "EUR", reason: "CORPORATE_ACTION", line: 5 },
    ]);
  });

  it("blocks an instrument in a currency the portfolio does not support", () => {
    const sek = `02-01-2024,09:00,EXAMPLE AB,ZZ0000000005,OMX,XSTO,10,"100,0000",SEK,"-1000,00",SEK,"-90,00","11,1111","-0,23","-1,00","-91,23",bbbbbbbb-0000-4000-8000-000000000002`;

    const { trades, blocked } = parseDegiroCsv(en(EUR_BUY, sek));

    expect(trades).toHaveLength(1);
    expect(blocked).toEqual([
      { isin: "ZZ0000000005", name: "EXAMPLE AB", currency: "SEK", reason: "UNSUPPORTED_CURRENCY", line: 3 },
    ]);
  });

  it("blocks an instrument whose value is not quantity × price (a bond quoted in %, an option)", () => {
    // 10 × 98.50 = 985.00, but a bond quoted in % of a 1,000 nominal is worth 98.50.
    const bondBuy = `02-01-2024,09:00,EXAMPLE BOND,ZZ0000000007,TDG,XFRA,10,"98,5000",EUR,"-98,50",EUR,"-98,50",,"0,00","-2,00","-100,50",o-7`;
    const bondSell = `03-01-2024,09:00,EXAMPLE BOND,ZZ0000000007,TDG,XFRA,-10,"99,0000",EUR,"99,00",EUR,"99,00",,"0,00","-2,00","97,00",o-7b`;

    const { trades, blocked } = parseDegiroCsv(en(bondSell, EUR_BUY, bondBuy));

    expect(trades.map((t) => t.isin)).toEqual(["ZZ0000000009"]);
    expect(blocked).toEqual([
      { isin: "ZZ0000000007", name: "EXAMPLE BOND", currency: "EUR", reason: "UNSUPPORTED_INSTRUMENT", line: 2 },
    ]);
  });

  it("blocks an ISIN traded in two currencies and imports the rest of the file", () => {
    const usd = EUR_BUY.replaceAll("EUR", "USD").replace(',,"0,00"', ',"1,0000","0,00"');

    const { trades, blocked } = parseDegiroCsv(en(EUR_BUY, usd, OTHER_BUY));

    expect(trades.map((t) => t.isin)).toEqual(["ZZ0000000008"]);
    expect(blocked).toEqual([
      { isin: "ZZ0000000009", name: "EXAMPLE FUND", currency: "EUR", reason: "MIXED_CURRENCY", line: 3 },
    ]);
  });
});

describe("parseDegiroCsv — London prices in pence (GBX)", () => {
  // INTERPRETATION of the layout (not seen in a public export): DEGIRO quotes LSE shares in pence.
  // The position is kept in pounds, a supported currency: price and value are divided by 100.
  it("reads a price in GBX with the value in GBP as pounds", () => {
    // 10 × 150p = 1,500p = £15.00; £15.00 / 0.85 GBP per EUR = €17.65. Fees (0.04 + 1.00) EUR × 0.85 = £0.884.
    const row = `02-01-2024,09:00,EXAMPLE PLC,ZZ0000000010,LSE,XLON,10,"150,0000",GBX,"-15,00",GBP,"-17,65","0,8500","-0,04","-1,00","-18,69",o-g`;

    const [trade] = parseDegiroCsv(en(row)).trades;

    expect(trade).toMatchObject({ currency: "GBP", kind: "buy", quantity: "10", price: "1.5", fees: "0.884" });
  });

  it("reads a price and a value both in GBX as pounds", () => {
    // The value 1,500.00p is £15.00; a rate quoted per pence (85 GBX per EUR) gives the same €17.65.
    const row = `02-01-2024,09:00,EXAMPLE PLC,ZZ0000000010,LSE,XLON,10,"150,0000",GBX,"-1500,00",GBX,"-17,65","85,0000","-0,04","-1,00","-18,69",o-g`;

    const [trade] = parseDegiroCsv(en(row)).trades;

    expect(trade).toMatchObject({ currency: "GBP", price: "1.5", fees: "0.884" });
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
});

describe("parseDegiroCsv — the GBX exchange rate is read by its magnitude", () => {
  // GBP per EUR has stayed within about 0.69–0.98 since 1999: a rate in [0.4, 2] is per pound, a
  // rate in [40, 200] is per penny; anything else is ambiguous and blocks the instrument.
  it("refuses pounds labelled as pence with a per-pound rate instead of importing them 100 times too small", () => {
    // 10 × 1.50 GBX = 15 GBX = £0.15, but the EUR value is €17.65: £0.15 / 0.85 = €0.18, so the row does not add up.
    const mislabelled = `02-01-2024,09:00,EXAMPLE PLC,ZZ0000000010,LSE,XLON,10,"1,5000",GBX,"-15,00",GBX,"-17,65","0,8500","-0,04","-1,00","-18,69",o-g`;

    expect(parseError(en(mislabelled))).toEqual({ code: "INVALID_ROW", line: 2 });
  });

  it("takes a per-penny rate on a tiny trade, where both readings would fit the EUR value", () => {
    // 1 × 1p = £0.01 = €0.01. The rate 85 is per penny: 0.85 GBP per EUR. Fee €3.90 × 0.85 = £3.315.
    const tiny = `02-01-2024,09:00,EXAMPLE PLC,ZZ0000000010,LSE,XLON,1,"1,0000",GBX,"-1,00",GBX,"-0,01","85,0000","0,00","-3,90","-3,91",o-t`;

    const [trade] = parseDegiroCsv(en(tiny)).trades;

    expect(trade).toMatchObject({ currency: "GBP", price: "0.01", fees: "3.315" });
  });

  it("blocks an instrument whose pence rate is neither per pound nor per penny", () => {
    const odd = `02-01-2024,09:00,EXAMPLE PLC,ZZ0000000010,LSE,XLON,10,"150,0000",GBX,"-15,00",GBP,"-17,65","8,5000","-0,04","-1,00","-18,69",o-g`;

    const { trades, blocked } = parseDegiroCsv(en(EUR_BUY, odd));

    expect(trades.map((t) => t.isin)).toEqual(["ZZ0000000009"]);
    expect(blocked).toEqual([
      { isin: "ZZ0000000010", name: "EXAMPLE PLC", currency: "GBP", reason: "UNCLEAR_EXCHANGE_RATE", line: 3 },
    ]);
  });
});
