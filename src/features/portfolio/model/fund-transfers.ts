// Fund transfers (traspasos) in the web app: which funds a position can transfer into and the
// pieces each in-leg inherits for the sale simulation. No React.

import type { OpenLot } from "@sextante/core/fiscal/plusvalias";
import type { Position, PositionLot } from "@sextante/core/portfolio/types";

/** Not implemented yet. */
export function transferDestinations(source: Position, positions: readonly Position[]): Position[] {
  void source;
  void positions;
  return [];
}

/** Not implemented yet. */
export function inheritedForSimulation(lots: readonly PositionLot[]): Map<string, OpenLot[]> {
  void lots;
  return new Map();
}
