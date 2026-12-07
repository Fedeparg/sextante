// Fund transfers (traspasos, art. 94.1.a LIRPF): moving units from one investment fund to another
// computes no gain, and the new units keep the acquisition value and date of the units transferred.
// Pure core module. Scope, fee rule and sources: see ./README.md.

import { QUANTITY_EPSILON } from "../inputs.js";
import { compareTradeLots, transferIdOf, walkLots, type OpenLot, type TradeLot } from "./plusvalias.js";

/** Sanitised fee: non-finite or negative counts as 0. */
const feeOf = (lot: TradeLot) => (Number.isFinite(lot.fees) && lot.fees > 0 ? lot.fees : 0);

/**
 * Turns the source pieces of a transfer into destination pieces: the in-leg's units are shared
 * among the pieces in proportion to their units (the last one takes the remainder, so none is
 * lost to rounding), and each piece keeps its total acquisition value and its date. The fees of
 * either leg are a cost of acquiring the new units (art. 35.1.b LIRPF; interpretation, see
 * README): they are spread per unit received.
 *
 * If the out-leg matched fewer units than it asked for (inconsistent history), the in-leg's units
 * for the unmatched share are not dropped: they enter as a purchase at the in-leg's own price (the
 * cost the API carried) on the transfer date, so no unit and no later sale disappears.
 */
function toDestinationPieces(source: readonly OpenLot[], outLot: TradeLot, inLot: TradeLot): OpenLot[] {
  const matched = source.reduce((sum, piece) => sum + piece.quantity, 0);
  // Within the quantity tolerance it matched everything: float leftovers must not become a piece.
  const share =
    outLot.quantity <= 0 ? 0 : matched + QUANTITY_EPSILON >= outLot.quantity ? 1 : matched / outLot.quantity;
  const units = inLot.quantity * share;
  const feesPerUnit = (feeOf(inLot) + feeOf(outLot)) / inLot.quantity;

  let assigned = 0;
  const pieces: OpenLot[] = source.map((piece, i) => {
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
  const unmatched = inLot.quantity - units;
  if (unmatched > 0) {
    const price = Number.isFinite(inLot.price) && inLot.price > 0 ? inLot.price : 0;
    pieces.push({ lotId: inLot.id, tradedAt: inLot.tradedAt, quantity: unmatched, price, feesPerUnit });
  }
  return pieces;
}

/**
 * Resolves every transfer of the given securities (each one, the history of a homogeneous
 * security): which pieces each in-leg inherits, by transfer id, for `walkLots(lots, { inherited })`.
 *
 * Transfers are resolved in the chronological order of their out-legs, so a chain (A → B → C) or a
 * round trip (A → B → A) sees, when walking each source, the transfers into it that came before.
 * An out-leg's pieces only depend on the history before it, and an in-leg never precedes its
 * out-leg (the API enforces it), so each source walk only needs the transfers already resolved.
 * A leg without its pair is ignored here (`walkLots` then treats an in-leg as a purchase), and so
 * is a transfer the API would refuse: an in-leg dated before its out-leg (the units would exist in
 * both funds at once) or, when `currencies` (one per security) is given, between two currencies
 * (cost in one currency must not be read in another).
 */
export function resolveFundTransfers(
  securities: readonly (readonly TradeLot[])[],
  currencies?: readonly string[],
): Map<string, OpenLot[]> {
  const sourceOf = new Map<string, number>();
  const securityOf = new Map<string, number>();
  const inLegs = new Map<string, TradeLot>();
  const outLegs: TradeLot[] = [];
  for (const [index, lots] of securities.entries()) {
    for (const lot of lots) {
      if (lot.kind === "transfer_out") {
        outLegs.push(lot);
        sourceOf.set(lot.id, index);
      } else if (lot.kind === "transfer_in") {
        inLegs.set(transferIdOf(lot), lot);
        securityOf.set(lot.id, index);
      }
    }
  }

  const inherited = new Map<string, OpenLot[]>();
  for (const out of outLegs.sort(compareTradeLots)) {
    const transferId = transferIdOf(out);
    const inLot = inLegs.get(transferId);
    const source = securities[sourceOf.get(out.id) ?? -1];
    if (!inLot || !source || !Number.isFinite(inLot.quantity) || inLot.quantity <= 0) continue;
    if (inLot.tradedAt < out.tradedAt) continue;
    const sourceCurrency = currencies?.[sourceOf.get(out.id) ?? -1];
    const destinationCurrency = currencies?.[securityOf.get(inLot.id) ?? -1];
    if (sourceCurrency !== destinationCurrency) continue;

    const leg = walkLots(source, { inherited }).transfers.find((t) => t.lotId === out.id);
    inherited.set(transferId, toDestinationPieces(leg?.matched ?? [], out, inLot));
  }
  return inherited;
}
