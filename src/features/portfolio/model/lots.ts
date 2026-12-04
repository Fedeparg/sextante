// Lot endpoint failures -> message key. The API's `message` is not shown: it is in Spanish
// and would stay untranslated in English; only the `code` is used.

import type { PositionLot } from "@sextante/core/portfolio/types";
import { createApiErrorMapper } from "@/shared/api/client";

/**
 * Key under `portfolio.lots.*`. There are two kinds of 400: the domain one (with `code`) and the
 * validation one (no `code`, explained as "check the data"). Everything else uses the common mapping.
 */
export const lotErrorKey = createApiErrorMapper({
  codes: {
    NEGATIVE_QUANTITY: "errorNegative",
    OVERFLOW: "errorOverflow",
    INVALID_DECIMAL: "errorInvalid",
    SAME_POSITION: "errorTransferSame",
    CURRENCY_MISMATCH: "errorTransferCurrency",
    NOT_A_FUND: "errorTransferNotFund",
    TRANSFER_LEG: "errorTransferLeg",
    // A new destination fund the user already holds (the duplicate rule of positions).
    DUPLICATE: "errorTransferExists",
    BROKER_REQUIRED: "errorTransferExists",
  },
  statuses: { 404: "errorNotFound" },
  invalidFallback: "errorInvalid",
});

/**
 * Does the position have sales? `null` if it is not known yet (lots loading or failed): callers
 * must treat `null` as "maybe", because deleting a position with sales removes them from the
 * capital gains report, and that warning must not be lost to a slow or failed load.
 */
export function positionHasSales(
  loadState: "loading" | "ready" | "error",
  lots: readonly PositionLot[],
): boolean | null {
  return loadState === "ready" ? lots.some((lot) => lot.kind === "sell") : null;
}

/**
 * Does the position have fund transfer legs? `null` while unknown, as `positionHasSales`: deleting
 * the position also deletes the other side of each transfer, in another fund.
 */
export function positionHasTransfers(
  loadState: "loading" | "ready" | "error",
  lots: readonly PositionLot[],
): boolean | null {
  return loadState === "ready" ? lots.some((lot) => lot.kind === "transfer_out" || lot.kind === "transfer_in") : null;
}
