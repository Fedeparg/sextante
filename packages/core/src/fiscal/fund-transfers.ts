// Fund transfers (traspasos, art. 94.1.a LIRPF): moving units from one investment fund to another
// computes no gain, and the new units keep the acquisition value and date of the units transferred.
// Pure core module. Scope, fee rule and sources: see ./README.md.

import { compareTradeLots, transferIdOf, walkLots, type OpenLot, type TradeLot } from "./plusvalias.js";

/**
 * Turns the source pieces of a transfer into destination pieces: the in-leg's units are shared
 * among the pieces in proportion to their units (the last one takes the remainder, so none is
 * lost to rounding), and each piece keeps its total acquisition value and its date. The in-leg's
 * fees are a cost of acquiring the new units (art. 35.1.b LIRPF): they are spread per unit received.
 *
 * If the out-leg matched fewer units than it asked for (inconsistent history), only that share of
 * the in-leg's units inherits a cost: the rest is ignored, as an oversell is.
 */
function toDestinationPieces(source: readonly OpenLot[], outQuantity: number, inLot: TradeLot): OpenLot[] {
  const matched = source.reduce((sum, piece) => sum + piece.quantity, 0);
  if (matched <= 0 || outQuantity <= 0) return [];
  const units = (inLot.quantity * matched) / outQuantity;
  const fees = Number.isFinite(inLot.fees) && inLot.fees > 0 ? inLot.fees : 0;
  const feesPerUnit = fees / inLot.quantity;

  let assigned = 0;
  return source.map((piece, i) => {
    const quantity = i === source.length - 1 ? units - assigned : (units * piece.quantity) / matched;
    assigned += quantity;
    const ratio = piece.quantity / quantity;
    return {
      lotId: `${inLot.id}:${piece.lotId}`,
      tradedAt: piece.tradedAt,
      quantity,
      price: piece.price * ratio,
      feesPerUnit: piece.feesPerUnit * ratio + feesPerUnit,
    };
  });
}

/**
 * Resolves every transfer of the given securities (each one, the history of a homogeneous
 * security): which pieces each in-leg inherits, by transfer id, for `walkLots(lots, { inherited })`.
 *
 * Transfers are resolved in the chronological order of their out-legs, so a chain (A → B → C) or a
 * round trip (A → B → A) sees, when walking each source, the transfers into it that came before.
 * An out-leg's pieces only depend on the history before it, and an in-leg never precedes its
 * out-leg (the API enforces it), so each source walk only needs the transfers already resolved.
 * A leg without its pair is ignored here (`walkLots` then treats an in-leg as a purchase).
 */
export function resolveFundTransfers(securities: readonly (readonly TradeLot[])[]): Map<string, OpenLot[]> {
  const sourceOf = new Map<string, number>();
  const inLegs = new Map<string, TradeLot>();
  const outLegs: TradeLot[] = [];
  for (const [index, lots] of securities.entries()) {
    for (const lot of lots) {
      if (lot.kind === "transfer_out") {
        outLegs.push(lot);
        sourceOf.set(lot.id, index);
      } else if (lot.kind === "transfer_in") {
        inLegs.set(transferIdOf(lot), lot);
      }
    }
  }

  const inherited = new Map<string, OpenLot[]>();
  for (const out of outLegs.sort(compareTradeLots)) {
    const transferId = transferIdOf(out);
    const inLot = inLegs.get(transferId);
    const source = securities[sourceOf.get(out.id) ?? -1];
    if (!inLot || !source || !Number.isFinite(inLot.quantity) || inLot.quantity <= 0) continue;

    const leg = walkLots(source, { inherited }).transfers.find((t) => t.lotId === out.id);
    if (leg) inherited.set(transferId, toDestinationPieces(leg.matched, out.quantity, inLot));
  }
  return inherited;
}
