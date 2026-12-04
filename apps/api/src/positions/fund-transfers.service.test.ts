import { NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { firstItem } from '@sextante/core/arrays';

import type { Database } from '../db/database.module.js';
import { positionLots, positions } from '../db/schema.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { buildPositionsStack } from '../../test/positions-stack.js';
import type { CreatePositionDto } from './dto/create-position.dto.js';
import type { FundTransfersService } from './fund-transfers.service.js';
import type { PositionLotsService } from './position-lots.service.js';
import type { PositionsService } from './positions.service.js';

/** A fixed date earlier than any date the tests use (creation sets `tradedAt` = today). */
const START_DATE = '2026-01-01';

describe('FundTransfersService (Postgres integration)', () => {
  let db: Database;
  let close: () => Promise<void>;
  let lots: PositionLotsService;
  let service: PositionsService;
  let transfers: FundTransfersService;

  beforeAll(() => {
    ({ db, close } = createTestDb());
    ({ lots, positions: service, transfers } = buildPositionsStack(db));
  });

  afterEach(async () => {
    await resetDb(db);
  });

  afterAll(async () => {
    await close();
  });

  /** A fund position whose initial buy is dated `START_DATE`. */
  async function fund(userId: string, partial: Partial<CreatePositionDto> & { ticker: string }) {
    const position = await service.create(userId, { quantity: 1, avgPrice: 100, assetClass: 'fund', ...partial });
    const initial = firstItem(await lots.listByPosition(userId, position.id));
    await lots.update(userId, position.id, initial.id, { tradedAt: START_DATE });
    return position;
  }

  const positionRow = async (id: string) => firstItem(await db.select().from(positions).where(eq(positions.id, id)));

  describe('create', () => {
    it('records both legs, realises nothing and carries the moving-average cost to the destination', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10, avgPrice: 100 });
      const x = await fund(userId, { ticker: 'FUNDX', quantity: 5, avgPrice: 20 });

      const { outLeg, inLeg } = await transfers.create(userId, z.id, {
        toPositionId: x.id,
        quantity: 4,
        receivedQuantity: 40,
        tradedAt: '2026-02-01',
      });

      // 4 units of Z leave at its average cost: 4 × 100 = 400 carried; 400 / 4 = 100 and 400 / 40 = 10 per unit.
      expect(outLeg).toMatchObject({ kind: 'transfer_out', positionId: z.id, quantity: 4, price: 100 });
      expect(inLeg).toMatchObject({ kind: 'transfer_in', positionId: x.id, quantity: 40, price: 10 });
      expect(outLeg.transferId).toBe(outLeg.id);
      expect(inLeg.transferId).toBe(outLeg.id);
      expect(outLeg.counterpartPositionId).toBe(x.id);
      expect(inLeg.counterpartPositionId).toBe(z.id);

      // Z: 6 units still at 100. X: 45 units costing 5 × 20 + 400 = 500 → 500 / 45 = 11.111111.
      expect(await positionRow(z.id)).toMatchObject({ quantity: '6.000000', avgPrice: '100.000000' });
      expect(await positionRow(x.id)).toMatchObject({ quantity: '45.000000', avgPrice: '11.111111' });

      // Invested before: 10 × 100 + 5 × 20 = 1,100. After: 6 × 100 + 45 × 11.111111 = 1,099.999995,
      // within the snapshot's rounding (45 units × half a millionth).
      expect(600 + 45 * 11.111111).toBeCloseTo(1100, 4);
    });

    it('lists the legs on each position with their pair', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10 });
      const x = await fund(userId, { ticker: 'FUNDX', quantity: 1 });

      await transfers.create(userId, z.id, {
        toPositionId: x.id,
        quantity: 10,
        receivedQuantity: 3,
        tradedAt: '2026-02-01',
      });

      const zLots = await lots.listByPosition(userId, z.id);
      const xLots = await lots.listByPosition(userId, x.id);
      expect(zLots.map((l) => [l.kind, l.counterpartPositionId])).toEqual([
        ['buy', null],
        ['transfer_out', x.id],
      ]);
      expect(xLots.map((l) => [l.kind, l.counterpartPositionId])).toEqual([
        ['buy', null],
        ['transfer_in', z.id],
      ]);
      expect((await lots.findAllByUser(userId)).filter((l) => l.transferId !== null)).toHaveLength(2);
    });

    it("answers 404 for another user's source or destination and writes nothing", async () => {
      const a = await insertUser(db, 'a@example.com');
      const b = await insertUser(db, 'b@example.com');
      const mine = await fund(a, { ticker: 'FUNDZ', quantity: 10 });
      const theirs = await fund(b, { ticker: 'FUNDX', quantity: 10 });

      const into = { quantity: 1, receivedQuantity: 1, tradedAt: '2026-02-01' };
      await expect(transfers.create(a, mine.id, { ...into, toPositionId: theirs.id })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(transfers.create(a, theirs.id, { ...into, toPositionId: mine.id })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_out'))).toEqual([]);
      expect(await positionRow(theirs.id)).toMatchObject({ quantity: '10.000000' });
    });

    it('rejects a transfer to itself, between currencies, from or to a non-fund, or of more units than held', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10 });
      const usd = await fund(userId, { ticker: 'FUNDU', quantity: 10, currency: 'USD' });
      const stock = await fund(userId, { ticker: 'AAPL', quantity: 10, assetClass: 'stock' });
      const x = await fund(userId, { ticker: 'FUNDX', quantity: 1 });
      const base = { quantity: 1, receivedQuantity: 1, tradedAt: '2026-02-01' };

      await expect(transfers.create(userId, z.id, { ...base, toPositionId: z.id })).rejects.toMatchObject({
        code: 'SAME_POSITION',
      });
      await expect(transfers.create(userId, z.id, { ...base, toPositionId: usd.id })).rejects.toMatchObject({
        code: 'CURRENCY_MISMATCH',
      });
      await expect(transfers.create(userId, z.id, { ...base, toPositionId: stock.id })).rejects.toMatchObject({
        code: 'NOT_A_FUND',
      });
      await expect(transfers.create(userId, stock.id, { ...base, toPositionId: z.id })).rejects.toMatchObject({
        code: 'NOT_A_FUND',
      });
      await expect(transfers.create(userId, z.id, { ...base, quantity: 11, toPositionId: x.id })).rejects.toMatchObject(
        { code: 'NEGATIVE_QUANTITY' },
      );

      expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_out'))).toEqual([]);
      expect(await positionRow(z.id)).toMatchObject({ quantity: '10.000000' });
      expect(await positionRow(x.id)).toMatchObject({ quantity: '1.000000' });
    });
  });
});
