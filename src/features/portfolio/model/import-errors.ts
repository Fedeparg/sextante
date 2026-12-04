// Maps failures of the broker import endpoints (Trade Republic, DEGIRO) to a message key under
// `portfolio.import.*`. Pure core (no React), testable.

import { ApiError, createApiErrorMapper } from "@/shared/api/client";

/**
 * Error message for the failure: the API code takes precedence over the status. A 400 without
 * its own code is not "check the form": there is no form here, only a file.
 */
export const importErrorKey = createApiErrorMapper({
  codes: {
    NOT_TRADE_REPUBLIC: "errorNotTradeRepublic",
    NOT_DEGIRO: "errorNotDegiro",
    EMPTY_FILE: "errorEmpty",
    MALFORMED_CSV: "errorMalformed",
    TOO_MANY_ROWS: "errorTooManyRows",
    INVALID_ROW: "errorInvalidRow",
    MIXED_CURRENCY: "errorMixedCurrency",
  },
  statuses: { 413: "errorTooLarge", 429: "errorRateLimit" },
  invalidFallback: "errorGeneric",
});

export type ImportErrorKey = ReturnType<typeof importErrorKey>;

/** Line of the file the API refused (`{ code, line }` of a DEGIRO 400), or `null`. */
export function importErrorLine(error: unknown): number | null {
  if (!(error instanceof ApiError) || typeof error.body !== "object" || error.body === null) return null;
  const line: unknown = "line" in error.body ? error.body.line : null;
  return typeof line === "number" && Number.isInteger(line) ? line : null;
}
