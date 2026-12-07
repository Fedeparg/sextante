import type { Position as PositionResponse, PositionLot as PositionLotResponse } from '@sextante/core/portfolio/types';

import type { Position, PositionLot } from '../db/schema.js';

/**
 * REST names of the core contracts. `numeric` columns (strings in Drizzle) are exposed as `number`
 * because the view is read-only; internal calculations do not go through here.
 */
export type { PositionResponse, PositionLotResponse };

/**
 * Row → response mappers for positions and lots. They live outside the services so REST, MCP and
 * the GDPR (RGPD) export reuse them alike.
 */
export function toPositionResponse(row: Position): PositionResponse {
  return {
    id: row.id,
    ticker: row.ticker,
    name: row.name,
    quantity: Number(row.quantity),
    avgPrice: Number(row.avgPrice),
    broker: row.broker,
    currency: row.currency,
    isDerivative: row.isDerivative,
    assetClass: row.assetClass,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * `counterpartPositionId` is the position of the other leg of a fund transfer; the lot reads join
 * it in (`PositionLotsService`), and it is `null` for a buy or a sell.
 */
export function toPositionLotResponse(
  row: PositionLot,
  counterpartPositionId: string | null = null,
): PositionLotResponse {
  return {
    id: row.id,
    positionId: row.positionId,
    kind: row.kind,
    quantity: Number(row.quantity),
    price: Number(row.price),
    fees: Number(row.fees),
    tradedAt: row.tradedAt,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    // Both legs share the out-leg's id as the transfer id.
    transferId: row.kind === 'transfer_out' ? row.id : row.transferSourceLotId,
    counterpartPositionId,
  };
}
