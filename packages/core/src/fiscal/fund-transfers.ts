// Fund transfers (traspasos, art. 94.1.a LIRPF). Pure core module. See ./README.md.

import type { OpenLot, TradeLot } from "./plusvalias.js";

/** Inherited pieces of each transfer, in destination units, by transfer id. */
export type InheritedLots = ReadonlyMap<string, readonly OpenLot[]>;

/** Not implemented yet. */
export function resolveFundTransfers(securities: readonly (readonly TradeLot[])[]): Map<string, OpenLot[]> {
  void securities;
  return new Map();
}
