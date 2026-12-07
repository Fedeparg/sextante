// Two-month rule (regla de los dos meses, art. 33.5.f LIRPF): losses from transfers of listed
// securities that are not computed because homogeneous securities (valores homogéneos) are
// repurchased in the two months before or after. Pure core module, with no currency conversion:
// it works in the position's currency. Criteria, assumptions and sources: see ./README.md
// (section `wash-sale.ts`).

import { QUANTITY_EPSILON } from "../inputs.js";
import { addMonths } from "../dates.js";
import {
  compareTradeLots,
  transferIdOf,
  walkLots,
  type LotWalk,
  type OpenLot,
  type RealisedSale,
  type TradeLot,
  type TransferOut,
} from "./plusvalias.js";

/** Part of a deferred loss that is integrated into a later sale. */
export interface WashSaleIntegration {
  /** Id of the sale that deferred the loss. */
  fromSaleId: string;
  /** Loss being integrated (≤ 0), in the position's currency. */
  loss: number;
}

/** Effect of the rule on a sale, in the position's currency. */
export interface SaleWashSale {
  /** Id of the sale (that of the sale lot). */
  saleId: string;
  /** Loss of this sale not computed for now (≤ 0). 0 if there is no homogeneous repurchase. */
  deferredLoss: number;
  /** Shares sold at a loss that are blocked by the homogeneous purchases. */
  deferredQuantity: number;
  /** Loss from earlier sales integrated into this one, as the securities that blocked them are transferred (≤ 0). */
  integratedLoss: number;
  /** Breakdown of `integratedLoss` by originating sale. */
  integratedFrom: WashSaleIntegration[];
}

/** State of a purchase: free part (not yet blocking any loss) and the losses it blocks. */
export interface PurchaseState {
  /** Fraction of the remaining units that blocks nothing (0..1); it is unit-independent. */
  free: number;
  tags: { saleId: string; loss: number }[];
}

/** State of the purchases that have blocked some loss, by lot id. */
type PurchaseStates = Map<string, PurchaseState>;

/**
 * Something that can block a loss: a purchase, or (interpretation, see README) the units a fund
 * transfer brings in, each inherited piece on the transfer date. `order` is its position in the
 * canonical order of the security's history.
 */
interface Acquisition {
  id: string;
  tradedAt: string;
  quantity: number;
  order: number;
}

/** A purchase in a sale's window with capacity to block shares. */
interface WindowCandidate {
  lotId: string;
  /** Shares it can still block for THIS sale. */
  capacity: number;
  /**
   * Shares its free part is expressed over: those held after the sale (earlier purchases) or
   * those bought (later ones).
   */
  reference: number;
}

/**
 * Blocking capacity of the purchases in a sale's window. Each purchased share blocks at most
 * once: what is blocked here is deducted from its purchase's free part (`PurchaseState.free`)
 * and is no longer available to later sales.
 */
class WindowCapacity {
  constructor(
    private readonly candidates: WindowCandidate[],
    private readonly states: PurchaseStates,
  ) {}

  /** Shares that can still be blocked in the window. */
  free(): number {
    return this.candidates.reduce((sum, c) => sum + c.capacity, 0);
  }

  /**
   * Blocks `quantity` shares from the window's purchases (oldest first), splitting `losses`
   * (loss per originating sale) in proportion to what each one blocks.
   */
  block(quantity: number, losses: ReadonlyMap<string, number>): void {
    let remaining = quantity;
    for (const candidate of this.candidates) {
      const taken = Math.min(candidate.capacity, remaining);
      if (taken <= QUANTITY_EPSILON) continue;
      const state = this.stateOf(candidate.lotId);
      state.free = Math.max(0, state.free - taken / candidate.reference);
      candidate.capacity -= taken;
      for (const [saleId, loss] of losses) state.tags.push({ saleId, loss: (loss * taken) / quantity });
      remaining -= taken;
    }
  }

  private stateOf(lotId: string): PurchaseState {
    const existing = this.states.get(lotId);
    if (existing) return existing;
    const created: PurchaseState = { free: 1, tags: [] };
    this.states.set(lotId, created);
    return created;
  }
}

/**
 * Step 1: the sale transfers shares that were blocking losses from earlier sales. The
 * proportional part of each loss is released (it leaves the purchase) and returned per
 * originating sale; step 3 decides whether it is integrated or deferred again.
 */
function releaseBlockedLosses(
  sale: RealisedSale,
  states: PurchaseStates,
  aliveAfter: ReadonlyMap<string, number>,
): { released: Map<string, number>; releasedQuantity: number } {
  const released = new Map<string, number>();
  let releasedQuantity = 0;
  for (const piece of sale.matched) {
    const state = states.get(piece.lotId);
    if (!state || state.tags.every((tag) => tag.loss === 0)) continue;
    const before = piece.quantity + (aliveAfter.get(piece.lotId) ?? 0);
    const sold = Math.min(1, piece.quantity / before);
    releasedQuantity += piece.quantity;
    for (const tag of state.tags) {
      const part = tag.loss * sold;
      tag.loss -= part;
      released.set(tag.saleId, (released.get(tag.saleId) ?? 0) + part);
    }
  }
  return { released, releasedQuantity };
}

/** Purchases in the sale's two-month window (both ends included) with free capacity. */
function collectWindowCandidates(
  sale: RealisedSale,
  purchases: readonly Acquisition[],
  orderOf: ReadonlyMap<string, number>,
  aliveAfter: ReadonlyMap<string, number>,
  states: PurchaseStates,
): WindowCapacity {
  const saleOrder = orderOf.get(sale.lotId) ?? Infinity;
  const windowStart = addMonths(sale.tradedAt, -2);
  const windowEnd = addMonths(sale.tradedAt, 2);
  const candidates: WindowCandidate[] = [];
  for (const purchase of purchases) {
    if (purchase.tradedAt < windowStart || purchase.tradedAt > windowEnd) continue;
    const before = purchase.order < saleOrder;
    const reference = before ? (aliveAfter.get(purchase.id) ?? 0) : purchase.quantity;
    const capacity = (states.get(purchase.id)?.free ?? 1) * reference;
    if (capacity > QUANTITY_EPSILON) candidates.push({ lotId: purchase.id, capacity, reference });
  }
  return new WindowCapacity(candidates, states);
}

/**
 * Step 2: the sale's own loss (its FIFO pieces with a loss) is deferred in the proportion of
 * shares the window can block.
 */
function deferOwnLoss(sale: RealisedSale, capacity: WindowCapacity, entry: SaleWashSale): void {
  const lossPieces = sale.matched.filter((m) => m.gain < 0);
  const lossQuantity = lossPieces.reduce((sum, m) => sum + m.quantity, 0);
  if (lossQuantity <= QUANTITY_EPSILON) return;
  const blocked = Math.min(lossQuantity, capacity.free());
  if (blocked <= QUANTITY_EPSILON) return;
  const deferred = (lossPieces.reduce((sum, m) => sum + m.gain, 0) * blocked) / lossQuantity;
  capacity.block(blocked, new Map([[sale.lotId, deferred]]));
  entry.deferredLoss = deferred;
  entry.deferredQuantity = blocked;
}

/**
 * Step 3: a transfer is definitive if no homogeneous securities are acquired in the two months
 * before or after. If there is a repurchase, the proportional part of what was released is
 * deferred again (with its originating sale) on the purchases that still have free capacity; the
 * rest is integrated into this sale.
 */
function integrateReleased(
  released: ReadonlyMap<string, number>,
  releasedQuantity: number,
  capacity: WindowCapacity,
  entry: SaleWashSale,
): void {
  const redeferred = Math.min(releasedQuantity, capacity.free());
  const ratio = redeferred > QUANTITY_EPSILON && releasedQuantity > 0 ? redeferred / releasedQuantity : 0;
  if (ratio > 0) {
    capacity.block(redeferred, new Map([...released].map(([saleId, loss]) => [saleId, loss * ratio])));
  }
  for (const [fromSaleId, loss] of released) {
    const integrated = loss * (1 - ratio);
    if (integrated === 0) continue;
    entry.integratedFrom.push({ fromSaleId, loss: integrated });
    entry.integratedLoss += integrated;
  }
}

/**
 * Computes which part of each sale's loss is not computed under the two-month rule and into which
 * later sale it is integrated. It receives the history of **one security** (all its positions
 * together, like FIFO) and, optionally, its `walkLots(lots, { trackOpenLots: true })`; if that is
 * missing or lacks the open lots, it is recomputed (with `options.inherited`, so the pieces a fund
 * transfer brings in are not mistaken for purchases on the transfer date). Returns one entry per
 * sale, in chronological order. Securities linked by transfers go through `computeWashSalesAcross`.
 *
 * Criterion (interpretation, see README):
 * - Window: date to date, both ends included (sale on 16/07 → 16/05 to 16/09).
 * - Only purchases whose shares are still held after the sale (earlier ones) or do not exist yet
 *   (later ones) block. Shares sold in the transaction itself do not count.
 * - Bonus issues are not purchases: they do not block (they are already spread across the lots).
 * - Units received by a fund transfer block as an acquisition on the transfer date
 *   (interpretation, see `acquisitionsOf`).
 * - Each FIFO piece of the sale is analysed: only the pieces with a loss. If fewer shares are
 *   repurchased than were sold at a loss, the proportional part is deferred.
 * - Each purchased share blocks at most once; several sales are handled in chronological order
 *   and each one consumes the oldest purchases in its window first.
 * - The loss is integrated, in the proportion sold, when those shares are transferred (FIFO)
 *   "for good" («de forma definitiva»): if that sale in turn has a repurchase in its window
 *   (whether at a gain or a loss), the proportional part stays deferred and moves to the new
 *   shares.
 *
 * Derivatives are subject to the rule too: the imported ones are warrants and certificates, which
 * are transferable securities (DGT V1790-07); V2172-21 only excludes contracts such as options
 * and futures. See ./README.md.
 */
export function computeWashSales(
  lots: readonly TradeLot[],
  walk?: LotWalk,
  options: WashSaleOptions = {},
): Map<string, SaleWashSale> {
  return runWashSales(lots, walk, options).sales;
}

/** Inputs of the two-month rule for a security that receives or sends fund transfers. */
export interface WashSaleOptions {
  /** Pieces each transfer in-leg inherits (`resolveFundTransfers`), by transfer id. */
  inherited?: ReadonlyMap<string, readonly OpenLot[]>;
  /**
   * Blocking state that earlier transfers carried into this security, by destination piece id
   * (`computeWashSalesAcross` builds it). Copied, never mutated.
   */
  carriedIn?: ReadonlyMap<string, PurchaseState>;
}

/** What `runWashSales` returns: each sale's effect and the state each out-leg carries away. */
interface WashSaleRun {
  sales: Map<string, SaleWashSale>;
  /** By transfer id: the blocking state of each source lot the out-leg took, in its share. */
  carriedOut: Map<string, Map<string, PurchaseState>>;
}

/**
 * The acquisitions that can block a loss: purchases (not bonus issues) and, as an interpretation
 * pending the tax adviser, each piece a fund transfer brings in, as an acquisition on the transfer
 * date (art. 33.5 asks whether homogeneous units were acquired in the window; in a transfer they
 * are subscribed then). Inherited pieces block one by one, so the units that block are the same
 * ones whose sale releases the loss. Effect: a transfer that arrives after a loss sale defers it
 * like a direct repurchase; one that arrives BEFORE the sale keeps the units' original dates for
 * FIFO, so the sale usually takes them first and they do not block it (only units still held after
 * a sale block). That second case favours the taxpayer and is flagged for the adviser (README).
 */
function acquisitionsOf(
  ordered: readonly TradeLot[],
  bonus: ReadonlySet<string>,
  inherited: WashSaleOptions["inherited"],
): Acquisition[] {
  const acquisitions: Acquisition[] = [];
  for (const [order, lot] of ordered.entries()) {
    if (!Number.isFinite(lot.quantity) || lot.quantity <= 0) continue;
    if (lot.kind === "buy" && !bonus.has(lot.id)) {
      acquisitions.push({ id: lot.id, tradedAt: lot.tradedAt, quantity: lot.quantity, order });
    } else if (lot.kind === "transfer_in") {
      const pieces = inherited?.get(transferIdOf(lot));
      if (pieces?.length) {
        for (const piece of pieces) {
          acquisitions.push({ id: piece.lotId, tradedAt: lot.tradedAt, quantity: piece.quantity, order });
        }
      } else {
        acquisitions.push({ id: lot.id, tradedAt: lot.tradedAt, quantity: lot.quantity, order });
      }
    }
  }
  return acquisitions;
}

/**
 * An out-leg takes units that may be blocking losses: the proportional part of each loss leaves
 * with them (it is not integrated: the units are not transmitted for good, they continue in the
 * destination fund, art. 94.1.a), together with the free fraction.
 */
function carryAway(
  transfer: TransferOut,
  states: PurchaseStates,
  aliveAfter: ReadonlyMap<string, number>,
): Map<string, PurchaseState> {
  const moved = new Map<string, PurchaseState>();
  for (const piece of transfer.matched) {
    const state = states.get(piece.lotId);
    if (!state) continue;
    const before = piece.quantity + (aliveAfter.get(piece.lotId) ?? 0);
    const share = before > 0 ? Math.min(1, piece.quantity / before) : 1;
    const tags = state.tags.flatMap((tag) => {
      const part = tag.loss * share;
      tag.loss -= part;
      return part === 0 ? [] : [{ saleId: tag.saleId, loss: part }];
    });
    moved.set(piece.lotId, { free: state.free, tags });
  }
  return moved;
}

/** `computeWashSales` plus what each fund transfer out-leg carries away (see `carryAway`). */
function runWashSales(lots: readonly TradeLot[], walk: LotWalk | undefined, options: WashSaleOptions): WashSaleRun {
  const tracked = walk?.openAfterSale
    ? walk
    : walkLots(lots, { trackOpenLots: true, ...(options.inherited ? { inherited: options.inherited } : {}) });
  const openAfterSale = tracked.openAfterSale;
  const ordered = [...lots].sort(compareTradeLots);
  const orderOf = new Map(ordered.map((lot, i) => [lot.id, i]));
  const purchases = acquisitionsOf(ordered, new Set(tracked.bonusIssueIds), options.inherited);

  const states: PurchaseStates = new Map();
  for (const [id, state] of options.carriedIn ?? []) {
    states.set(id, { free: state.free, tags: state.tags.map((tag) => ({ ...tag })) });
  }
  const result = new Map<string, SaleWashSale>();
  const carriedOut = new Map<string, Map<string, PurchaseState>>();

  // Sales and out-legs in chronological order: an out-leg moves the losses its units block.
  const events = [
    ...tracked.sales.map((sale) => ({ kind: "sale" as const, sale })),
    ...tracked.transfers.map((transfer) => ({ kind: "transfer" as const, transfer })),
  ].sort(
    (a, b) =>
      (orderOf.get(a.kind === "sale" ? a.sale.lotId : a.transfer.lotId) ?? 0) -
      (orderOf.get(b.kind === "sale" ? b.sale.lotId : b.transfer.lotId) ?? 0),
  );

  for (const event of events) {
    if (event.kind === "transfer") {
      const { transfer } = event;
      const aliveAfter = new Map((openAfterSale?.get(transfer.lotId) ?? []).map((l) => [l.lotId, l.quantity]));
      carriedOut.set(transfer.transferId, carryAway(transfer, states, aliveAfter));
      continue;
    }
    const { sale } = event;
    const aliveAfter = new Map((openAfterSale?.get(sale.lotId) ?? []).map((l) => [l.lotId, l.quantity]));
    const entry: SaleWashSale = {
      saleId: sale.lotId,
      deferredLoss: 0,
      deferredQuantity: 0,
      integratedLoss: 0,
      integratedFrom: [],
    };
    result.set(sale.lotId, entry);

    // The order of the steps matters: what is released (1) is computed before the sale consumes
    // its window's capacity with its own loss (2), which takes priority over deferring the
    // released amount again (3).
    const { released, releasedQuantity } = releaseBlockedLosses(sale, states, aliveAfter);
    const capacity = collectWindowCandidates(sale, purchases, orderOf, aliveAfter, states);
    deferOwnLoss(sale, capacity, entry);
    integrateReleased(released, releasedQuantity, capacity, entry);
  }

  return { sales: result, carriedOut };
}

/**
 * The two-month rule over securities linked by fund transfers: a loss blocked by units that are
 * transferred travels with them (pro rata to the units moved) and is integrated when the
 * destination sells them, never lost (art. 33.5 last paragraph read with art. 94.1.a;
 * interpretation, see README). Transfers are followed in the order of their out-legs, as in
 * `resolveFundTransfers`. Returns each security's sales effect, aligned with `securities`.
 */
export function computeWashSalesAcross(
  securities: readonly (readonly TradeLot[])[],
  inherited: ReadonlyMap<string, readonly OpenLot[]>,
): Map<string, SaleWashSale>[] {
  const walkOf = (lots: readonly TradeLot[]) => walkLots(lots, { trackOpenLots: true, inherited });
  const inLegs = new Map<string, TradeLot>();
  const outLegs: { lot: TradeLot; source: number }[] = [];
  for (const [source, lots] of securities.entries()) {
    for (const lot of lots) {
      if (lot.kind === "transfer_in") inLegs.set(transferIdOf(lot), lot);
      else if (lot.kind === "transfer_out") outLegs.push({ lot, source });
    }
  }

  const carriedIn = new Map<string, PurchaseState>();
  for (const { lot, source } of outLegs.sort((a, b) => compareTradeLots(a.lot, b.lot))) {
    const lots = securities[source];
    const inLeg = inLegs.get(transferIdOf(lot));
    if (!lots || !inLeg || !(inherited.get(transferIdOf(lot))?.length ?? 0)) continue;
    const moved = runWashSales(lots, walkOf(lots), { inherited, carriedIn }).carriedOut.get(transferIdOf(lot));
    // The destination piece of each source lot has the id `resolveFundTransfers` gives it.
    for (const [sourceLotId, state] of moved ?? []) carriedIn.set(`${inLeg.id}:${sourceLotId}`, state);
  }

  return securities.map((lots) => runWashSales(lots, walkOf(lots), { inherited, carriedIn }).sales);
}
