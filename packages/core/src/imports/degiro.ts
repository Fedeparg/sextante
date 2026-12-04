// Parser for DEGIRO's "Transactions" export. Not implemented yet.

import type { ImportParseResult } from "./types.js";

export type DegiroParseErrorCode =
  "EMPTY_FILE" | "MALFORMED_CSV" | "NOT_DEGIRO" | "TOO_MANY_ROWS" | "INVALID_ROW" | "MIXED_CURRENCY";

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

export function parseDegiroCsv(text: string): ImportParseResult {
  void text;
  return { trades: [], income: [], skipped: [], warnings: [] };
}
