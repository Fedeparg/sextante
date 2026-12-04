import { ConflictException, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { firstItem } from '@sextante/core/arrays';

import type { Database, DatabaseOrTransaction } from '../db/database.module.js';
import { positionLots, positions } from '../db/schema.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { stub } from '../../test/factories.js';
import { buildPositionsStack } from '../../test/positions-stack.js';
import { todayUtc } from '../common/dates.js';
import type { PriceHistoryService } from '../prices/price-history.service.js';
import { createFundTransferSchema } from './dto/create-fund-transfer.dto.js';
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

  describe('editing and deleting', () => {
    /** Z (10 @ 100) → X (1 @ 100): 4 units of Z become 40 of X on 2026-02-01. */
    async function transferred(userId: string) {
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10, avgPrice: 100 });
      const x = await fund(userId, { ticker: 'FUNDX', quantity: 1, avgPrice: 100 });
      const legs = await transfers.create(userId, z.id, {
        toPositionId: x.id,
        quantity: 4,
        receivedQuantity: 40,
        tradedAt: '2026-02-01',
      });
      return { z, x, ...legs };
    }

    it.each(['outLeg', 'inLeg'] as const)(
      'deleting the %s deletes both legs and recomputes both positions',
      async (side) => {
        const userId = await insertUser(db, 'a@example.com');
        const { z, x, ...legs } = await transferred(userId);
        const leg = legs[side];

        await lots.remove(userId, leg.positionId, leg.id);

        expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_out'))).toEqual([]);
        expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_in'))).toEqual([]);
        expect(await positionRow(z.id)).toMatchObject({ quantity: '10.000000', avgPrice: '100.000000' });
        expect(await positionRow(x.id)).toMatchObject({ quantity: '1.000000', avgPrice: '100.000000' });
      },
    );

    it('a chain of transfers past the cap is a client error with a code, not a 500', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 1 });

      await expect(lots.recompute(db, z.id, new Set(), 65)).rejects.toMatchObject({ code: 'TRANSFER_CHAIN_TOO_LONG' });
    });

    it('a leg cannot be edited: 409 TRANSFER_LEG', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const { inLeg, outLeg } = await transferred(userId);

      for (const leg of [inLeg, outLeg]) {
        await expect(lots.update(userId, leg.positionId, leg.id, { quantity: 1 })).rejects.toBeInstanceOf(
          ConflictException,
        );
      }
    });

    it('editing an earlier source lot updates the cost carried into the destination', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const { z, x, inLeg } = await transferred(userId);
      const initial = firstItem(await lots.listByPosition(userId, z.id));

      // Z's buy now costs 150: 4 × 150 = 600 carried → 600 / 40 = 15 per unit received;
      // X: 1 × 100 + 40 × 15 = 700 over 41 units = 17.073171.
      await lots.update(userId, z.id, initial.id, { price: 150 });

      const received = (await lots.listByPosition(userId, x.id)).find((l) => l.id === inLeg.id);
      expect(received?.price).toBe(15);
      expect(await positionRow(x.id)).toMatchObject({ quantity: '41.000000', avgPrice: '17.073171' });
    });

    it('changing the currency or the asset class of a fund with transfers is refused: 409 TRANSFERS_FIX_CURRENCY', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const { z, x } = await transferred(userId);

      for (const id of [z.id, x.id]) {
        for (const change of [{ currency: 'USD' as const }, { assetClass: 'stock' as const }]) {
          await expect(service.update(userId, id, change)).rejects.toMatchObject({
            response: { code: 'TRANSFERS_FIX_CURRENCY' },
          });
        }
        // Renaming is still fine.
        await expect(service.update(userId, id, { name: 'Renamed' })).resolves.toMatchObject({ name: 'Renamed' });
      }
      expect(await positionRow(z.id)).toMatchObject({ currency: 'EUR', assetClass: 'fund' });
    });

    it('deleting a fund with transfers is refused until they are deleted: 409 HAS_TRANSFERS', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const { z, x, outLeg } = await transferred(userId);

      for (const id of [z.id, x.id]) {
        await expect(service.remove(userId, id)).rejects.toMatchObject({ response: { code: 'HAS_TRANSFERS' } });
      }
      expect(await positionRow(z.id)).toMatchObject({ quantity: '6.000000' });

      await lots.remove(userId, z.id, outLeg.id);
      await service.remove(userId, x.id);
      expect(await positionRow(z.id)).toMatchObject({ quantity: '10.000000' });
    });

    it('declaring the amounts by hand is refused while the position has transfers: 409 HAS_TRANSFERS', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const { z, x } = await transferred(userId);

      for (const id of [z.id, x.id]) {
        await expect(service.update(userId, id, { quantity: 99, avgPrice: 1 })).rejects.toMatchObject({
          response: { code: 'HAS_TRANSFERS' },
        });
      }
    });
  });

  describe('into a fund not held yet', () => {
    it('creates the destination fund with only the units received', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10, avgPrice: 100, broker: 'MyInvestor' });

      const { inLeg } = await transfers.create(userId, z.id, {
        newFund: { ticker: ' fundx ', name: 'Fund X', broker: 'MyInvestor' },
        quantity: 10,
        receivedQuantity: 500,
        tradedAt: '2026-02-01',
      });

      // 10 × 100 = 1,000 carried over 500 units = 2 per unit.
      const created = await positionRow(inLeg.positionId);
      expect(created).toMatchObject({
        userId,
        ticker: 'FUNDX',
        name: 'Fund X',
        broker: 'MyInvestor',
        currency: 'EUR',
        assetClass: 'fund',
        quantity: '500.000000',
        avgPrice: '2.000000',
      });
      expect((await lots.listByPosition(userId, created.id)).map((l) => l.kind)).toEqual(['transfer_in']);
    });

    it('primes the price of the new fund after committing, like a position created by hand', async () => {
      const primed: [string, string][] = [];
      const stack = buildPositionsStack(db, {
        prices: stub<PriceHistoryService>({
          primeSymbol: (ticker: string, currency: string) => {
            primed.push([ticker, currency]);
            return Promise.resolve();
          },
        }),
      });
      const userId = await insertUser(db, 'a@example.com');
      const z = await stack.positions.create(userId, {
        ticker: 'FUNDZ',
        quantity: 10,
        avgPrice: 100,
        assetClass: 'fund',
      });
      primed.length = 0;

      await stack.transfers.create(userId, z.id, {
        newFund: { ticker: 'FUNDX' },
        quantity: 1,
        receivedQuantity: 1,
        tradedAt: todayUtc(),
      });

      expect(primed).toEqual([['FUNDX', 'EUR']]);
    });

    it('refuses a new fund the user already has at that broker (409) and writes nothing', async () => {
      const userId = await insertUser(db, 'a@example.com');
      const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10, broker: 'MyInvestor' });
      await fund(userId, { ticker: 'FUNDX', quantity: 1, broker: 'MyInvestor' });

      await expect(
        transfers.create(userId, z.id, {
          newFund: { ticker: 'FUNDX', broker: 'myinvestor' },
          quantity: 1,
          receivedQuantity: 1,
          tradedAt: '2026-02-01',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await db.select().from(positions).where(eq(positions.userId, userId))).toHaveLength(2);
      expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_out'))).toEqual([]);
    });

    it('takes exactly one destination: an existing position or a new fund', () => {
      const base = { quantity: 1, receivedQuantity: 1, tradedAt: '2026-02-01' };
      const id = '00000000-0000-4000-8000-000000000000';
      expect(createFundTransferSchema.safeParse({ ...base, toPositionId: id }).success).toBe(true);
      expect(createFundTransferSchema.safeParse({ ...base, newFund: { ticker: 'X' } }).success).toBe(true);
      expect(createFundTransferSchema.safeParse(base).success).toBe(false);
      expect(createFundTransferSchema.safeParse({ ...base, toPositionId: id, newFund: { ticker: 'X' } }).success).toBe(
        false,
      );
      expect(createFundTransferSchema.safeParse({ ...base, newFund: { ticker: '' } }).success).toBe(false);
    });
  });

  describe('concurrency: checks read locked rows', () => {
    /** Waits until some query on the test database is blocked on a row lock. */
    async function untilBlocked(): Promise<void> {
      for (let i = 0; i < 200; i++) {
        const [row] = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`,
        );
        if ((row?.n ?? 0) > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('no query blocked on a lock');
    }

    /**
     * Holds a transaction open on another connection: `work` runs inside it, then it waits for
     * `release()` before committing. `ready` resolves once `work` is done.
     */
    function heldTransaction(on: Database, work: (tx: DatabaseOrTransaction) => Promise<void>) {
      let release = () => {};
      let ready = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const done = new Promise<void>((resolve) => (ready = resolve));
      const committed = on.transaction(async (tx) => {
        await work(tx);
        ready();
        await gate;
      });
      return { ready: done, release, committed };
    }

    /** Inserts both legs of a transfer inside `tx`, holding the source's row lock (as `create` does). */
    async function transferInProgress(
      tx: DatabaseOrTransaction,
      userId: string,
      sourceId: string,
      destinationId: string,
    ) {
      await tx.select({ id: positions.id }).from(positions).where(eq(positions.id, sourceId)).for('no key update');
      const out = firstItem(
        await tx
          .insert(positionLots)
          .values({
            positionId: sourceId,
            userId,
            kind: 'transfer_out',
            quantity: '1',
            price: '100',
            tradedAt: '2026-02-01',
          })
          .returning(),
      );
      await tx.insert(positionLots).values({
        positionId: destinationId,
        userId,
        kind: 'transfer_in',
        quantity: '1',
        price: '100',
        tradedAt: '2026-02-01',
        transferSourceLotId: out.id,
      });
    }

    it.each([
      [
        'a currency change',
        'TRANSFERS_FIX_CURRENCY',
        (stack: ReturnType<typeof buildPositionsStack>, userId: string, id: string) =>
          stack.positions.update(userId, id, { currency: 'USD' }),
      ],
      [
        'a delete',
        'HAS_TRANSFERS',
        (stack: ReturnType<typeof buildPositionsStack>, userId: string, id: string) =>
          stack.positions.remove(userId, id),
      ],
    ])('%s that waits on a transfer in progress sees it and answers 409 %s', async (_case, code, act) => {
      const concurrent = createTestDb({ max: 4 });
      try {
        const stack = buildPositionsStack(concurrent.db);
        const userId = await insertUser(db, 'a@example.com');
        const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10 });
        const x = await fund(userId, { ticker: 'FUNDX', quantity: 1 });

        const held = heldTransaction(concurrent.db, (tx) => transferInProgress(tx, userId, z.id, x.id));
        await held.ready;
        const result = act(stack, userId, z.id);
        await untilBlocked();
        held.release();
        await held.committed;

        await expect(result).rejects.toMatchObject({ response: { code } });
        expect(await positionRow(z.id)).toMatchObject({ currency: 'EUR' });
      } finally {
        await concurrent.close();
      }
    });

    it('a transfer that waits on a currency change in progress sees the new currency', async () => {
      const concurrent = createTestDb({ max: 4 });
      try {
        const stack = buildPositionsStack(concurrent.db);
        const userId = await insertUser(db, 'a@example.com');
        const z = await fund(userId, { ticker: 'FUNDZ', quantity: 10 });
        const x = await fund(userId, { ticker: 'FUNDX', quantity: 1 });

        const held = heldTransaction(concurrent.db, async (tx) => {
          await tx.update(positions).set({ currency: 'USD' }).where(eq(positions.id, z.id));
        });
        await held.ready;
        const result = stack.transfers.create(userId, z.id, {
          toPositionId: x.id,
          quantity: 1,
          receivedQuantity: 1,
          tradedAt: '2026-02-01',
        });
        await untilBlocked();
        held.release();
        await held.committed;

        await expect(result).rejects.toMatchObject({ code: 'CURRENCY_MISMATCH' });
        expect(await db.select().from(positionLots).where(eq(positionLots.kind, 'transfer_out'))).toEqual([]);
      } finally {
        await concurrent.close();
      }
    });
  });
});
