// Parser for DEGIRO's "Transactions" export (Inbox → Transactions → CSV). Pure logic: takes the
// text and returns normalized trades and skipped rows, or refuses the whole file.
//
// DEGIRO does not document the layout. It was checked against public examples (see the header of
// `degiro.test.ts` for the URLs): the Spanish and the English header of the current layout, 17
// columns plus an optional trailing unnamed one, dates `DD-MM-YYYY`, decimals with a comma or a
// point depending on the user's settings, a signed quantity (negative = sell), prices in the
// instrument's currency and fees in EUR. Older layouts (19 columns, a currency column after each
// amount) and other languages are refused rather than guessed.
//
// Unlike Trade Republic's, a row that cannot be read makes the WHOLE file fail (with its line):
// a missing buy or sell would silently corrupt the FIFO history of that instrument. A readable row
// Sextante cannot model (another currency, a bond, a corporate event, an ISIN in two currencies)
// leaves out that instrument whole, and it is reported in `blocked`.

import { SUPPORTED_CURRENCIES } from "../contracts.js";
import { compareStrings } from "../compare.js";
import { CsvSyntaxError, parseCsv, type CsvRecord } from "./csv.js";
import { absUnits, formatUnits, parseUnits } from "./decimal.js";
import { MAX_IMPORT_ROWS } from "./limits.js";
import type {
  ImportBlockedInstrument,
  ImportBlockReason,
  ImportedTrade,
  ImportParseResult,
  ImportSkippedRow,
} from "./types.js";

/** Spanish header of the export. The unnamed columns hold the currency of the amount before them. */
export const DEGIRO_HEADER_ES = [
  "Fecha",
  "Hora",
  "Producto",
  "ISIN",
  "Bolsa de referencia",
  "Centro de ejecución",
  "Número",
  "Precio",
  "",
  "Valor local",
  "",
  "Valor EUR",
  "Tipo de cambio",
  "Comisión AutoFX",
  "Costes de transacción y/o externos EUR",
  "Total EUR",
  "ID Orden",
] as const;

/** English header of the export, column for column the Spanish one. */
export const DEGIRO_HEADER_EN = [
  "Date",
  "Time",
  "Product",
  "ISIN",
  "Reference exchange",
  "Venue",
  "Quantity",
  "Price",
  "",
  "Local value",
  "",
  "Value EUR",
  "Exchange rate",
  "AutoFX Fee",
  "Transaction and/or third party fees EUR",
  "Total EUR",
  "Order ID",
] as const;

/** Column positions, the same in both languages. Index 17 is the optional trailing column. */
const COL = {
  date: 0,
  time: 1,
  product: 2,
  isin: 3,
  quantity: 6,
  price: 7,
  priceCurrency: 8,
  localValue: 9,
  localCurrency: 10,
  valueEur: 11,
  rate: 12,
  autoFxFee: 13,
  fees: 14,
  total: 15,
  orderId: 16,
  trailing: 17,
} as const;

const NAMED_COLUMNS = DEGIRO_HEADER_EN.length;
const NUMERIC_COLUMNS = [
  COL.quantity,
  COL.price,
  COL.localValue,
  COL.valueEur,
  COL.rate,
  COL.autoFxFee,
  COL.fees,
  COL.total,
] as const;

/** Scale of `position_lots`: amounts are rounded here, half-up, so nothing depends on the DB. */
const SCALE = 6;
const ONE = 10n ** BigInt(SCALE);

const ISIN = /^[A-Z0-9]{12}$/;
const DATE = /^(\d{2})-(\d{2})-(\d{4})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CURRENCY = /^[A-Z]{3}$/;
const ORDER_ID = /^[A-Za-z0-9-]{1,64}$/;

export type DegiroParseErrorCode =
  /** Empty or without any data row. */
  | "EMPTY_FILE"
  /** Not a well-formed CSV. */
  | "MALFORMED_CSV"
  /** The header is not the one of a DEGIRO transactions export in Spanish or English. */
  | "NOT_DEGIRO"
  | "TOO_MANY_ROWS"
  /** A data row cannot be read: the line is in `line`. */
  | "INVALID_ROW";

/** The file cannot be imported. `line` (1-based) points at the offending row, if there is one. */
export class DegiroParseError extends Error {
  constructor(
    readonly code: DegiroParseErrorCode,
    message: string,
    readonly line: number | null = null,
  ) {
    super(message);
    this.name = "DegiroParseError";
  }
}

const invalidRow = (line: number, reason: string) =>
  new DegiroParseError("INVALID_ROW", `Line ${line} cannot be read: ${reason}`, line);

/** Is it one of the two known headers, with or without the trailing unnamed column? */
function isDegiroHeader(fields: readonly string[]): boolean {
  const cells = fields.map((cell) => cell.trim());
  if (cells.length === NAMED_COLUMNS + 1 && cells[NAMED_COLUMNS] === "") cells.pop();
  if (cells.length !== NAMED_COLUMNS) return false;
  return [DEGIRO_HEADER_ES, DEGIRO_HEADER_EN].some((header) => header.every((column, i) => cells[i] === column));
}

/** `DD-MM-YYYY` → `YYYY-MM-DD`, or `null` if it is not a real calendar date. */
function isoDate(raw: string): string | null {
  const match = DATE.exec(raw);
  if (!match) return null;
  const [, day = "", month = "", year = ""] = match;
  const iso = `${year}-${month}-${day}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso ? null : iso;
}

/**
 * Decimal separator of the file, decided once: a comma anywhere in a numeric column means the
 * comma is the separator. Then a point is refused instead of read as a thousands separator.
 */
function usesDecimalComma(records: readonly CsvRecord[]): boolean {
  return records.some((record) => NUMERIC_COLUMNS.some((col) => (record.fields[col] ?? "").includes(",")));
}

/** Product of two scale-6 amounts, back to scale 6 (half-up on the absolute value). */
function multiply(a: bigint, b: bigint): bigint {
  const product = a * b;
  const magnitude = absUnits(product);
  const rounded = magnitude / ONE + ((magnitude % ONE) * 2n >= ONE ? 1n : 0n);
  return product < 0n ? -rounded : rounded;
}

/** 64-bit FNV-1a of a string, in hex: a short, stable, dependency-free fingerprint. */
function fingerprint(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const char of text) {
    hash ^= BigInt(char.codePointAt(0) ?? 0);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

type ParsedRow =
  | { line: number; trade: ImportedTrade }
  | { line: number; skip: ImportSkippedRow["reason"] }
  | { line: number; block: ImportBlockReason; isin: string; name: string; currency: string | null };

/** Pence: DEGIRO quotes London shares in GBX; positions are kept in GBP, a supported currency. */
const PENCE = "GBX";

/**
 * GBP per EUR of a pence row's rate, chosen by its magnitude, never by which reading fits (on a
 * tiny trade both fit the EUR value within rounding). GBP per EUR has stayed within about
 * 0.69–0.98 since 1999: a rate in [0.4, 2] is per pound; one in [40, 200] is per penny (÷ 100).
 * Anything else is ambiguous: `null`.
 */
function perPoundRate(rate: bigint): bigint | null {
  if (rate >= (ONE * 4n) / 10n && rate <= ONE * 2n) return rate;
  if (rate >= ONE * 40n && rate <= ONE * 200n) return rate / 100n;
  return null;
}

/**
 * Reads one data row. A row that cannot be read throws `INVALID_ROW` with its line (the file is
 * not this export, or was edited); a well-formed row Sextante cannot model blocks its instrument.
 */
function parseRow(record: CsvRecord, decimalComma: boolean): ParsedRow {
  const { line, fields } = record;
  if (fields.length !== NAMED_COLUMNS && fields.length !== NAMED_COLUMNS + 1) {
    throw invalidRow(line, `expected ${NAMED_COLUMNS} columns, found ${fields.length}`);
  }
  const cell = (col: number) => (fields[col] ?? "").trim();
  const amount = (col: number): bigint | null => {
    const raw = cell(col);
    if (raw === "") return null;
    if (decimalComma && raw.includes(".")) throw invalidRow(line, "a decimal point in a file that uses commas");
    const units = parseUnits(decimalComma ? raw.replace(",", ".") : raw, SCALE);
    if (units === null) throw invalidRow(line, "a number cannot be read");
    return units;
  };

  const rawPrice = amount(COL.price);
  const quantity = amount(COL.quantity);
  const total = amount(COL.total);
  const rawLocalValue = amount(COL.localValue);
  const noCash = (rawPrice ?? 0n) === 0n && (total ?? 0n) === 0n && (rawLocalValue ?? 0n) === 0n;
  // A row with no price, no cash and no units is an information line about a corporate event.
  if (noCash && (quantity ?? 0n) === 0n) return { line, skip: "corporate_action" };

  const tradedAt = isoDate(cell(COL.date));
  if (tradedAt === null) throw invalidRow(line, "the date is not a real DD-MM-YYYY date");
  const time = cell(COL.time);
  if (!TIME.test(time)) throw invalidRow(line, "the time is not HH:MM");
  const isin = cell(COL.isin);
  if (!ISIN.test(isin)) throw invalidRow(line, "the ISIN is not valid");
  const name = cell(COL.product);
  // Units moved with no price or cash (rights, a split leg): not a buy or a sell.
  if (noCash) {
    const raw = cell(COL.priceCurrency);
    return {
      line,
      block: "CORPORATE_ACTION",
      isin,
      name,
      currency: CURRENCY.test(raw) ? (raw === PENCE ? "GBP" : raw) : null,
    };
  }
  if (rawPrice === null || rawPrice < 0n) throw invalidRow(line, "the price is missing or negative");
  if (quantity === null || quantity === 0n) throw invalidRow(line, "the quantity is missing or zero");
  if (rawLocalValue === null) throw invalidRow(line, "the local value is missing");

  const priceCurrency = cell(COL.priceCurrency);
  const localCurrency = cell(COL.localCurrency);
  if (!CURRENCY.test(priceCurrency) || !CURRENCY.test(localCurrency)) {
    throw invalidRow(line, "a currency is not a three-letter code");
  }
  // Pence are read as pounds (interpretation of the layout; see the tests).
  const inPence = priceCurrency === PENCE || localCurrency === PENCE;
  const price = priceCurrency === PENCE ? rawPrice / 100n : rawPrice;
  const localValue = localCurrency === PENCE ? rawLocalValue / 100n : rawLocalValue;
  const currency = priceCurrency === PENCE ? "GBP" : priceCurrency;
  if ((localCurrency === PENCE ? "GBP" : localCurrency) !== currency) {
    throw invalidRow(line, "the price and the local value are not in the same currency");
  }
  if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(currency)) {
    return { line, block: "UNSUPPORTED_CURRENCY", isin, name, currency };
  }

  // A buy pays (negative value) and a sell receives (positive value).
  const kind = quantity > 0n ? "buy" : "sell";
  if ((kind === "buy" && localValue > 0n) || (kind === "sell" && localValue < 0n)) {
    throw invalidRow(line, "the sign of the value does not match the quantity");
  }
  // |value| must be quantity × price (the price has 4 decimals, the value 2). Otherwise it is a bond
  // quoted as a percentage of its nominal or a contract with a multiplier: its own instrument.
  const units = absUnits(quantity);
  const tolerance = ONE / 100n + multiply(units, ONE / 10_000n);
  if (absUnits(absUnits(localValue) - multiply(units, price)) > tolerance) {
    return { line, block: "UNSUPPORTED_INSTRUMENT", isin, name, currency };
  }

  const autoFxFee = amount(COL.autoFxFee) ?? 0n;
  const fees = amount(COL.fees) ?? 0n;
  if (autoFxFee > 0n || fees > 0n) throw invalidRow(line, "a fee is positive");
  // Both are costs of the trade (art. 35 LIRPF; the AutoFX one is an interpretation), in EUR.
  const feesEur = -(autoFxFee + fees);

  let feesInCurrency = feesEur;
  if (currency !== "EUR") {
    const rate = amount(COL.rate);
    const valueEur = amount(COL.valueEur);
    if (rate === null || rate <= 0n || valueEur === null) {
      if (feesEur !== 0n) throw invalidRow(line, "a foreign-currency row has no exchange rate for its fees");
    } else {
      // The rate is units of the currency per EUR: |local value| / rate must give the EUR value.
      const perUnit = inPence ? perPoundRate(rate) : rate;
      if (perUnit === null) return { line, block: "UNCLEAR_EXCHANGE_RATE", isin, name, currency };
      const eur = absUnits(valueEur);
      if (absUnits((absUnits(localValue) * ONE) / perUnit - eur) > ONE / 50n + eur / 100n) {
        throw invalidRow(line, "the exchange rate does not turn the local value into the EUR value");
      }
      feesInCurrency = multiply(feesEur, perUnit);
    }
  }

  // Some exports leave "Order ID" empty and put the id in the trailing unnamed column.
  const orderId = [cell(COL.trailing), cell(COL.orderId)].find((id) => id !== "") ?? "";
  if (orderId !== "" && !ORDER_ID.test(orderId)) throw invalidRow(line, "the order id is not valid");

  return {
    line,
    trade: {
      // Completed with the fingerprint once every row is known (see `assignIds`).
      externalId: orderId || isin,
      isin,
      name,
      assetClass: null,
      currency,
      kind,
      quantity: formatUnits(units, SCALE),
      price: formatUnits(price, SCALE),
      fees: formatUnits(feesInCurrency, SCALE),
      tradedAt,
      // DEGIRO's local time, not UTC: it only orders the trades of this file.
      executedAt: `${tradedAt}T${time}:00.000000Z`,
    },
  };
}

/**
 * Idempotency key of each trade. DEGIRO has no id per execution (the partial fills of an order
 * share the order id), so the key is the order id (or the ISIN) plus a fingerprint of the
 * execution: ISIN, date and time, kind, quantity, price and its occurrence among identical
 * executions in the file, counted in file order. The same execution in an overlapping export gets
 * the same key; two identical fills get different ones.
 */
function assignIds(rows: readonly { trade: ImportedTrade }[]): void {
  const seen = new Map<string, number>();
  for (const { trade } of rows) {
    const execution = [trade.externalId, trade.isin, trade.executedAt, trade.kind, trade.quantity, trade.price].join(
      "|",
    );
    const occurrence = (seen.get(execution) ?? 0) + 1;
    seen.set(execution, occurrence);
    trade.externalId = `${trade.externalId}:${fingerprint(`${execution}|${occurrence}`)}`;
  }
}

/**
 * Parses DEGIRO's transactions export.
 *
 * @throws {DegiroParseError} if the file is not that export or any row cannot be read.
 */
export function parseDegiroCsv(text: string): ImportParseResult {
  let records: CsvRecord[];
  try {
    records = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvSyntaxError) {
      throw new DegiroParseError("MALFORMED_CSV", `The file is not a valid CSV (line ${error.line})`, error.line);
    }
    throw error;
  }

  const [header, ...data] = records;
  if (!header) throw new DegiroParseError("EMPTY_FILE", "The file is empty");
  if (!isDegiroHeader(header.fields)) {
    throw new DegiroParseError("NOT_DEGIRO", "The header does not match a DEGIRO transactions export");
  }
  if (data.length === 0) throw new DegiroParseError("EMPTY_FILE", "The file has no transactions");
  if (data.length > MAX_IMPORT_ROWS) {
    throw new DegiroParseError("TOO_MANY_ROWS", `The file has more than ${MAX_IMPORT_ROWS} rows`);
  }

  const decimalComma = usesDecimalComma(data);
  const rows: { line: number; trade: ImportedTrade }[] = [];
  const skipped: ImportSkippedRow[] = [];
  // Per ISIN: the first row's name and currency, and the first reason to leave it out.
  const first = new Map<string, { name: string; currency: string | null }>();
  const blockedBy = new Map<string, ImportBlockedInstrument>();
  const block = (isin: string, reason: ImportBlockedInstrument["reason"], line: number) => {
    const known = first.get(isin);
    if (!blockedBy.has(isin)) {
      blockedBy.set(isin, { isin, name: known?.name ?? "", currency: known?.currency ?? null, reason, line });
    }
  };

  for (const record of data) {
    const row = parseRow(record, decimalComma);
    if ("skip" in row) {
      skipped.push({ line: row.line, type: "", reason: row.skip });
      continue;
    }
    const isin = "block" in row ? row.isin : row.trade.isin;
    if (!first.has(isin)) {
      first.set(isin, {
        name: "block" in row ? row.name : row.trade.name,
        currency: "block" in row ? row.currency : null,
      });
    }
    if ("block" in row) {
      block(isin, row.block, row.line);
      continue;
    }
    const known = first.get(isin);
    if (known && known.currency !== null && known.currency !== row.trade.currency) {
      block(isin, "MIXED_CURRENCY", row.line);
      continue;
    }
    if (known) known.currency = row.trade.currency;
    rows.push(row);
  }

  // Never part of an instrument: a blocked ISIN loses every one of its trades.
  const trades = rows.filter(({ trade }) => !blockedBy.has(trade.isin));
  assignIds(trades);
  // Oldest first. The file is newest first, so within the same minute the lower line is older.
  trades.sort((a, b) => compareStrings(a.trade.executedAt, b.trade.executedAt) || b.line - a.line);
  return {
    trades: trades.map(({ trade }) => trade),
    income: [],
    skipped,
    blocked: [...blockedBy.values()].sort((a, b) => a.line - b.line),
    warnings: [],
  };
}
