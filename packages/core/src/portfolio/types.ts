/**
 * Portfolio types, shared by the server component and the client island. It must not import
 * `server-only` or `next/headers` so it can be loaded in the client bundle.
 */

/** Price as served by `GET /api/prices`. */
export type PriceInfo = {
  symbol: string;
  close: number;
  currency: string;
  date: string;
  /** ISO read instant; with intraday refreshes it changes during the day. */
  fetchedAt: string;
  /** Close before `date` (`null` for the first data point), for the day's change. */
  previousClose: number | null;
};

/**
 * Exchange rates (`GET /api/prices/fx`). `rates[CCY]` = USD per unit of that currency (USD = 1), so
 * converting A→B is `amount * rates[A] / rates[B]`.
 */
export type FxRates = {
  rates: Record<string, number>;
  /** Date (YYYY-MM-DD) of the most recent rate, or null if there are none. */
  asOf: string | null;
};

export type InstrumentType = "equity" | "etf" | "fund" | "crypto" | "index" | "currency" | "other";

export type InstrumentSearchResult = {
  /** The source's exact symbol, ready to store as `ticker` (e.g. "BTC-USD"). */
  symbol: string;
  name: string;
  type: InstrumentType;
  exchange: string | null;
};

/**
 * Asset class, to know which block of the tax return its sales go in: stocks (boxes for shares
 * admitted to trading, "acciones admitidas a negociación"), funds and ETFs (collective investment
 * undertakings, "instituciones de inversión colectiva"), derivatives (other assets, "otros
 * elementos patrimoniales") or other. `null` while unknown.
 */
export const ASSET_CLASSES = ["stock", "fund", "derivative", "other"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export type Position = {
  id: string;
  ticker: string;
  name: string | null;
  quantity: number;
  avgPrice: number;
  broker: string | null;
  currency: string;
  /** Derivative: recorded but neither valued nor included in the totals. */
  isDerivative: boolean;
  assetClass: AssetClass | null;
  createdAt: string;
};

/**
 * `transfer_out` and `transfer_in` are the two legs of a fund transfer (traspaso, art. 94 LIRPF):
 * units leave one fund and enter another without realising a gain. See `fiscal/fund-transfers.ts`.
 */
export const POSITION_LOT_KINDS = ["buy", "sell", "transfer_out", "transfer_in"] as const;
export type PositionLotKind = (typeof POSITION_LOT_KINDS)[number];

/**
 * Trade of a position (`GET /api/positions/:positionId/lots`). It has no currency of its own: its
 * amounts are in its position's currency, so they can be summed without converting.
 */
export type PositionLot = {
  id: string;
  positionId: string;
  kind: PositionLotKind;
  /** Units; always > 0 (`kind` gives the sign). */
  quantity: number;
  /** Unit price of the trade. */
  price: number;
  /** Fees and costs: excluded from the average price, included for tax purposes. */
  fees: number;
  /** Trade date (`YYYY-MM-DD`). */
  tradedAt: string;
  note: string | null;
  /** DB creation instant (ISO); breaks ties between same-day trades. */
  createdAt: string;
  /** Fund transfer the lot is a leg of (the same id on both legs), or `null` for a buy or sell. */
  transferId: string | null;
  /** Position of the other leg of the transfer, or `null` for a buy or sell. */
  counterpartPositionId: string | null;
};

/** Kinds a lot can be created with by hand; transfer legs are created in pairs (`TransferPayload`). */
export type TradeLotKind = "buy" | "sell";

export type LotPayload = {
  kind: TradeLotKind;
  quantity: number;
  price: number;
  fees: number;
  tradedAt: string;
  note?: string;
};

/**
 * Body of `POST /api/positions/:positionId/transfers`: a fund transfer out of that position into
 * an existing fund position or a new one (exactly one of the two).
 */
export type TransferPayload = (
  | { toPositionId: string; newFund?: undefined }
  | { toPositionId?: undefined; newFund: { ticker: string; name?: string; broker?: string } }
) & {
  /** Units that leave the source fund. */
  quantity: number;
  /** Units received in the destination fund. */
  receivedQuantity: number;
  fees: number;
  tradedAt: string;
  note?: string;
};

export type PositionPayload = {
  ticker: string;
  name?: string;
  quantity: number;
  avgPrice: number;
  broker?: string;
  currency: string;
  assetClass?: AssetClass;
};

export interface HistoryPointDto {
  date: string;
  invested: number | null;
  marketValue: number | null;
  pnlAbs: number | null;
  pnlPct: number | null;
  valuedPositions: number;
  totalPositions: number;
  /** `true` if the point predates tracking in Sextante: reconstructed from the lots (see `portfolio-snapshots.service.ts`). */
  estimated: boolean;
}

export interface PortfolioHistoryDto {
  display: string;
  /** Storage currency (EUR). */
  base: string;
  points: HistoryPointDto[];
}
