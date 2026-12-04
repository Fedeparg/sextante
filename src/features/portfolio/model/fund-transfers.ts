// Fund transfers (traspasos, art. 94.1.a LIRPF) in the web app: which funds a position can
// transfer into and the pieces each in-leg inherits for the sale simulation. No React.

import { resolveFundTransfers } from "@sextante/core/fiscal/fund-transfers";
import type { OpenLot } from "@sextante/core/fiscal/plusvalias";
import type { Position, PositionLot } from "@sextante/core/portfolio/types";

/**
 * The user's other fund positions in the same currency: the API only accepts transfers between
 * funds (`assetClass: "fund"`) and does not convert currencies. Empty if the source is not a fund.
 */
export function transferDestinations(source: Position, positions: readonly Position[]): Position[] {
  if (source.assetClass !== "fund") return [];
  return positions.filter((p) => p.id !== source.id && p.assetClass === "fund" && p.currency === source.currency);
}

/**
 * What each transfer in-leg inherits (by transfer id), from the user's whole history
 * (`GET /api/positions/lots`). Each position is walked as one security, as the simulation does.
 */
export function inheritedForSimulation(lots: readonly PositionLot[]): Map<string, OpenLot[]> {
  const byPosition = new Map<string, PositionLot[]>();
  for (const lot of lots) {
    const list = byPosition.get(lot.positionId);
    if (list) list.push(lot);
    else byPosition.set(lot.positionId, [lot]);
  }
  return resolveFundTransfers([...byPosition.values()]);
}

/** Does any position have a fund transfer leg? The tax report then explains its interpretations. */
export function hasFundTransfers(positions: readonly { lots: readonly Pick<PositionLot, "kind">[] }[]): boolean {
  return positions.some((p) => p.lots.some((lot) => lot.kind === "transfer_in" || lot.kind === "transfer_out"));
}

/**
 * The simulation of a position that received a transfer falls back to the carried cost on the
 * transfer date when the whole history could not be loaded: the user must be told.
 */
export function inheritedUnavailable(receivesTransfers: boolean, status: "loading" | "ready" | "error"): boolean {
  return receivesTransfers && status === "error";
}
