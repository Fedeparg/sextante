import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { inArray } from 'drizzle-orm';
import { firstItem } from '@sextante/core/arrays';

import { DomainError } from '../common/domain-error.js';
import { isPgError, PG_UNIQUE_VIOLATION, retryOnDeadlock } from '../common/pg-error.js';
import { DRIZZLE, type Database } from '../db/database.module.js';
import { positionLots } from '../db/schema.js';
import type { CreateFundTransferDto } from './dto/create-fund-transfer.dto.js';
import { findOwnedPosition, lockPositionsInOrder } from './position-access.js';
import {
  LOT_CHANGED_EVENT,
  POSITION_CREATED_EVENT,
  type LotChangedEvent,
  type PositionCreatedEvent,
} from './position-events.js';
import { PositionLotsService } from './position-lots.service.js';
import { PositionsService } from './positions.service.js';
import { PriceHistoryService } from '../prices/price-history.service.js';
import { toPositionLotResponse, type PositionLotResponse } from './position.mapper.js';

export type FundTransferErrorCode = 'SAME_POSITION' | 'CURRENCY_MISMATCH' | 'NOT_A_FUND' | 'NO_DESTINATION';

/** A transfer the client can fix (the edge translates it to 400; see `DomainError`). */
export class FundTransferError extends DomainError {
  constructor(
    readonly code: FundTransferErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'FundTransferError';
  }
}

/** The two legs of a recorded transfer. */
export interface FundTransferResponse {
  outLeg: PositionLotResponse;
  inLeg: PositionLotResponse;
}

/**
 * Fund transfers (traspasos, art. 94.1.a LIRPF) between two of the user's fund positions: units
 * leave one fund and enter another without realising a gain, and the units received keep the cost
 * and dates of the ones that left (`@sextante/core/fiscal/fund-transfers`). Stored as a pair of
 * lots: the out-leg in the source and the in-leg, which points at it, in the destination. Deleting
 * either leg deletes both (`PositionLotsService.remove`); the legs cannot be edited.
 */
@Injectable()
export class FundTransfersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly lots: PositionLotsService,
    private readonly positions: PositionsService,
    private readonly prices: PriceHistoryService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Records a transfer and recomputes both positions in one transaction: moving more units than
   * the source holds (`NEGATIVE_QUANTITY`) rolls it back. 404 if either position is not the
   * user's. With `newFund`, the destination fund is created in that same transaction.
   */
  async create(userId: string, sourceId: string, dto: CreateFundTransferDto): Promise<FundTransferResponse> {
    // Set inside the transaction callback (a holder, so the compiler does not narrow it to `null`).
    const opened: { fund: { ticker: string; currency: string } | null } = { fund: null };
    const transfer = await retryOnDeadlock(() =>
      this.db.transaction(async (tx) => {
        opened.fund = null; // a retried attempt starts from scratch
        // Ownership first (404), then the row locks in id order, then the checks on the locked rows:
        // a concurrent currency or class change commits before them or waits for this transfer.
        await findOwnedPosition(tx, userId, sourceId);
        if (dto.toPositionId !== undefined) await findOwnedPosition(tx, userId, dto.toPositionId);
        await lockPositionsInOrder(tx, dto.toPositionId === undefined ? [sourceId] : [sourceId, dto.toPositionId]);
        const source = await findOwnedPosition(tx, userId, sourceId);
        if (source.assetClass !== 'fund') {
          throw new FundTransferError('NOT_A_FUND', 'Solo se puede traspasar entre posiciones de tipo fondo');
        }
        let destination;
        if (dto.newFund !== undefined) {
          destination = await this.positions.createEmptyFund(tx, userId, { ...dto.newFund, currency: source.currency });
          opened.fund = { ticker: destination.ticker, currency: destination.currency };
        } else if (dto.toPositionId !== undefined) {
          destination = await findOwnedPosition(tx, userId, dto.toPositionId);
        } else {
          // The DTO already demands one of the two; a direct caller gets the same 400.
          throw new FundTransferError('NO_DESTINATION', 'Indica el fondo de destino');
        }
        if (source.id === destination.id) {
          throw new FundTransferError('SAME_POSITION', 'El fondo de origen y el de destino deben ser distintos');
        }
        if (source.assetClass !== 'fund' || destination.assetClass !== 'fund') {
          throw new FundTransferError('NOT_A_FUND', 'Solo se puede traspasar entre posiciones de tipo fondo');
        }
        if (source.currency !== destination.currency) {
          throw new FundTransferError('CURRENCY_MISMATCH', 'Los dos fondos deben estar en la misma divisa');
        }

        // The in-leg is created 1 ms after its out-leg: on the same day, the canonical order
        // `(tradedAt, createdAt, id)` must never put it first.
        const createdAt = new Date();
        const outLeg = firstItem(
          await tx
            .insert(positionLots)
            .values({
              positionId: source.id,
              userId,
              kind: 'transfer_out',
              quantity: dto.quantity.toString(),
              // Placeholder: `recompute` writes the carried cost per unit.
              price: '0',
              tradedAt: dto.tradedAt,
              note: dto.note || null,
              createdAt,
            })
            .returning(),
        );
        const inLeg = firstItem(
          await tx
            .insert(positionLots)
            .values({
              positionId: destination.id,
              userId,
              kind: 'transfer_in',
              quantity: dto.receivedQuantity.toString(),
              price: '0',
              fees: (dto.fees ?? 0).toString(),
              tradedAt: dto.tradedAt,
              note: dto.note || null,
              transferSourceLotId: outLeg.id,
              createdAt: new Date(createdAt.getTime() + 1),
            })
            .returning(),
        );

        await this.lots.recompute(tx, source.id);
        await this.lots.recompute(tx, destination.id);

        const legs = await tx
          .select()
          .from(positionLots)
          .where(inArray(positionLots.id, [outLeg.id, inLeg.id]));
        const [out, into] = [legs.find((l) => l.id === outLeg.id), legs.find((l) => l.id === inLeg.id)];
        return {
          outLeg: toPositionLotResponse(out ?? outLeg, destination.id),
          inLeg: toPositionLotResponse(into ?? inLeg, source.id),
        };
      }),
    ).catch((error: unknown) => {
      // A concurrent creation of the same fund slipped past the duplicate check.
      if (isPgError(error, PG_UNIQUE_VIOLATION)) {
        throw new ConflictException({ code: 'DUPLICATE', message: 'Ya tienes este fondo en este bróker' });
      }
      throw error;
    });

    if (opened.fund) {
      // As `PositionsService.create`: the price on the fly, outside the transaction, fault-tolerant.
      await this.prices.primeSymbol(opened.fund.ticker, opened.fund.currency);
      this.events.emit(POSITION_CREATED_EVENT, { userId } satisfies PositionCreatedEvent);
    }
    for (const positionId of [transfer.outLeg.positionId, transfer.inLeg.positionId]) {
      this.events.emit(LOT_CHANGED_EVENT, { userId, positionId } satisfies LotChangedEvent);
    }
    return transfer;
  }
}
