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

export function toPositionLotResponse(row: PositionLot): PositionLotResponse {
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
  };
}
