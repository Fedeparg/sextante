import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { firstItem, itemAt } from '@sextante/core/arrays';
import { TRADE_REPUBLIC_HEADER } from '@sextante/core/imports/trade-republic';
import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '../db/database.module.js';
import { incomeEvents, positionLots, positions } from '../db/schema.js';
import type { DividendResolutionService } from '../income/dividend-resolution.service.js';
import { IncomeService } from '../income/income.service.js';
import { LOT_CHANGED_EVENT } from '../positions/position-events.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { buildPositionsStack, pricesStub } from '../../test/positions-stack.js';
import { ImportsService } from './imports.service.js';
import { PostImportTasks } from './post-import.tasks.js';
import { TradeImportWriter } from './trade-import.writer.js';
import { TRADE_REPUBLIC_BROKER } from './trade-republic-import.model.js';
import { TradeRepublicImportPlanner } from './trade-republic-import.planner.js';
import { stub } from '../../test/factories.js';

/** Resolution with market data has its own test; here it does nothing. */
const dividendsStub = stub<DividendResolutionService>({ resolvePending: () => Promise.resolve(0) });

/** The import graph as Nest wires it, with prices and dividends as no-ops. */
function buildImportsService(db: Database, events: EventEmitter2 = new EventEmitter2()): ImportsService {
  const income = new IncomeService(db);
  return new ImportsService(
    new TradeRepublicImportPlanner(db, income),
    new TradeImportWriter(db, buildPositionsStack(db).lots, income),
    new PostImportTasks(pricesStub, events, dividendsStub),
    events,
  );
}

type Fields = Partial<Record<(typeof TRADE_REPUBLIC_HEADER)[number], string>>;

const ETF = 'ZZ00EXAMPL01';
const STOCK = 'ZZ00STOCK002';
const DERIVATIVE = 'ZZ00DERIV003';

let counter = 0;

/** A synthetic trade row. `day` (1-28) sets the date and instant; the id is unique. */
function trade(
  kind: 'BUY' | 'SELL',
  isin: string,
  shares: string,
  price: string,
  day: number,
  extra: Fields = {},
): string {
  const date = `2025-03-${String(day).padStart(2, '0')}`;
  const signed = kind === 'SELL' ? `-${shares}` : shares;
  const fields: Fields = {
    datetime: `${date}T10:00:00.123456Z`,
    date,
    account_type: 'DEFAULT',
    category: 'TRADING',
    type: kind,
    asset_class: isin === DERIVATIVE ? 'DERIVATIVE' : isin === ETF ? 'FUND' : 'STOCK',
    name: `Instrument ${isin}`,
    symbol: isin,
    shares: signed,
    price,
    currency: 'EUR',
    transaction_id: `00000000-0000-0000-0000-${String(++counter).padStart(12, '0')}`,
    ...extra,
  };
  return TRADE_REPUBLIC_HEADER.map((column) => `"${fields[column] ?? ''}"`).join(',');
}

function csv(...rows: string[]): string {
  const header = TRADE_REPUBLIC_HEADER.map((column) => `"${column}"`).join(',');
  return `${[header, ...rows].join('\n')}\n`;
}

describe('ImportsService (Postgres integration)', () => {
  let db: Database;
  let close: () => Promise<void>;
  let service: ImportsService;

  beforeAll(() => {
    ({ db, close } = createTestDb());
    service = buildImportsService(db);
  });

  afterEach(async () => {
    await resetDb(db);
  });

  afterAll(async () => {
    await close();
  });

  async function positionsOf(userId: string) {
    return db.select().from(positions).where(eq(positions.userId, userId));
  }

  async function lotsOf(userId: string) {
    return db
      .select()
      .from(positionLots)
      .where(eq(positionLots.userId, userId))
      .orderBy(asc(positionLots.tradedAt), asc(positionLots.createdAt));
  }

  it('creates the position with ticker = ISIN, broker, EUR currency and lots with fees and external id', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const result = await service.confirm(
      userId,
      csv(trade('BUY', ETF, '2', '100', 3, { fee: '-1.00' }), trade('BUY', ETF, '2', '110', 5)),
    );

    expect(result.totals).toEqual({ lotsCreated: 2, duplicates: 0, failedPositions: 0 });
    expect(result.positions[0]).toMatchObject({ isin: ETF, status: 'created', lotsCreated: 2, quantity: 4 });

    const [position] = await positionsOf(userId);
    expect(position).toMatchObject({
      ticker: ETF,
      name: `Instrument ${ETF}`,
      broker: TRADE_REPUBLIC_BROKER,
      currency: 'EUR',
      quantity: '4.000000',
      avgPrice: '105.000000',
    });

    const lots = await lotsOf(userId);
    expect(lots).toHaveLength(2);
    expect(lots[0]).toMatchObject({ kind: 'buy', fees: '1.000000', tradedAt: '2025-03-03' });
    expect(itemAt(lots, 0).externalId).toMatch(/^trade-republic:00000000-/);
    // Manual lots carry no external id: here there are only imported ones.
    expect(lots.every((lot) => lot.externalId !== null)).toBe(true);
  });

  it('extends an existing Trade Republic position instead of failing as a duplicate', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const existing = firstItem(
      await db
        .insert(positions)
        .values({ userId, ticker: ETF, quantity: '0', avgPrice: '0', broker: 'trade republic', currency: 'EUR' })
        .returning(),
    );
    await db.insert(positionLots).values({
      positionId: existing.id,
      userId,
      kind: 'buy',
      quantity: '1',
      price: '90',
      tradedAt: '2025-01-01',
    });
    await db.update(positions).set({ quantity: '1', avgPrice: '90' }).where(eq(positions.id, existing.id));

    const plan = await service.preview(userId, csv(trade('BUY', ETF, '1', '110', 3)));
    // Average cost with the execution prices: (90 + 110) / 2.
    expect(plan.positions[0]).toMatchObject({
      action: 'extend',
      currentQuantity: 1,
      resultingQuantity: 2,
      resultingAvgPrice: 100,
    });

    const result = await service.confirm(userId, csv(trade('BUY', ETF, '1', '110', 3)));
    expect(itemAt(result.positions, 0).status).toBe('extended');

    const all = await positionsOf(userId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: existing.id, quantity: '2.000000', avgPrice: '100.000000' });
  });

  it('importing into an existing position emits LOT_CHANGED_EVENT (and into a new one, does not)', async () => {
    const events = new EventEmitter2();
    const emitted: unknown[] = [];
    events.on(LOT_CHANGED_EVENT, (payload: unknown) => emitted.push(payload));
    const svc = buildImportsService(db, events);
    const userId = await insertUser(db, 'a@example.com');

    await svc.confirm(userId, csv(trade('BUY', ETF, '1', '100', 1)));
    expect(emitted).toEqual([]);

    const second = trade('BUY', ETF, '2', '100', 2);
    await svc.confirm(userId, csv(second));
    const position = firstItem(await positionsOf(userId));
    expect(emitted).toEqual([{ userId, positionId: position.id }]);

    // Re-importing with no new lots does not emit.
    await svc.confirm(userId, csv(second));
    expect(emitted).toHaveLength(1);
  });

  it('a partial sale leaves the correct average price and remaining quantity', async () => {
    const userId = await insertUser(db, 'a@example.com');
    await service.confirm(
      userId,
      csv(
        trade('BUY', STOCK, '10', '50', 3),
        trade('BUY', STOCK, '10', '70', 4),
        trade('SELL', STOCK, '5', '90', 5),
        trade('BUY', STOCK, '5', '100', 6),
      ),
    );
    // Moving average cost (the semantics of `lot-aggregate.ts`): 20 at an average of 60; the sale
    // of 5 removes cost at the average (unchanged) and the last buy recomputes it: (900 + 500) / 20.
    const [position] = await positionsOf(userId);
    expect(position).toMatchObject({ quantity: '20.000000', avgPrice: '70.000000' });
  });

  it('respects the execution order within the same day', async () => {
    const userId = await insertUser(db, 'a@example.com');
    // The sale goes BEFORE the same-day buy only if its instant is earlier: an arbitrary insertion
    // order would produce a negative quantity.
    const result = await service.confirm(
      userId,
      csv(
        trade('BUY', STOCK, '5', '10', 3, { datetime: '2025-03-03T08:00:00.000000Z' }),
        trade('SELL', STOCK, '5', '12', 3, { datetime: '2025-03-03T09:00:00.000000Z' }),
        trade('BUY', STOCK, '3', '11', 3, { datetime: '2025-03-03T10:00:00.000000Z' }),
      ),
    );
    expect(result.totals.failedPositions).toBe(0);
    const [position] = await positionsOf(userId);
    expect(position).toMatchObject({ quantity: '3.000000', avgPrice: '11.000000' });
  });

  it('re-importing the same file changes nothing', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const file = csv(trade('BUY', ETF, '2', '100', 3), trade('SELL', ETF, '1', '120', 4));

    await service.confirm(userId, file);
    const before = { positions: await positionsOf(userId), lots: await lotsOf(userId) };

    const again = await service.confirm(userId, file);
    expect(again.totals).toEqual({ lotsCreated: 0, duplicates: 2, failedPositions: 0 });
    expect(itemAt(again.positions, 0).status).toBe('unchanged');
    expect({ positions: await positionsOf(userId), lots: await lotsOf(userId) }).toEqual(before);

    const plan = await service.preview(userId, file);
    expect(plan.totals).toEqual({ newLots: 0, duplicates: 2 });
    expect(plan.positions[0]).toMatchObject({ newBuys: 0, newSells: 0, duplicates: 2 });
  });

  it('imports only the new trades of a file that extends the previous one', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const first = trade('BUY', ETF, '2', '100', 3);
    await service.confirm(userId, csv(first));

    const result = await service.confirm(userId, csv(first, trade('BUY', ETF, '1', '130', 9)));
    expect(result.totals).toEqual({ lotsCreated: 1, duplicates: 1, failedPositions: 0 });
    const position = firstItem(await positionsOf(userId));
    expect(position.quantity).toBe('3.000000');
  });

  it('rolls back only the position whose quantity would go negative and confirms the rest', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const file = csv(
      trade('BUY', ETF, '2', '100', 3),
      trade('SELL', STOCK, '5', '10', 4), // sells without having bought
      trade('BUY', STOCK, '1', '10', 5),
    );

    const plan = await service.preview(userId, file);
    const blocked = plan.positions.find((p) => p.isin === STOCK);
    expect(blocked).toMatchObject({ blockedBy: 'NEGATIVE_QUANTITY', resultingQuantity: null, resultingAvgPrice: null });

    const result = await service.confirm(userId, file);
    expect(result.totals.failedPositions).toBe(1);
    expect(result.positions.find((p) => p.isin === STOCK)).toMatchObject({
      status: 'failed',
      failure: 'NEGATIVE_QUANTITY',
      lotsCreated: 0,
    });
    expect(result.positions.find((p) => p.isin === ETF)?.status).toBe('created');

    // The failed position leaves nothing behind (neither the position nor its lots).
    expect((await positionsOf(userId)).map((p) => p.ticker)).toEqual([ETF]);
    expect(await lotsOf(userId)).toHaveLength(1);
  });

  it('isolates users: same file, each with their own lots', async () => {
    const userA = await insertUser(db, 'a@example.com');
    const userB = await insertUser(db, 'b@example.com');
    const file = csv(trade('BUY', ETF, '2', '100', 3));

    await service.confirm(userA, file);
    // For B the file is new even though A already imported those same ids.
    const plan = await service.preview(userB, file);
    expect(plan.positions[0]).toMatchObject({ action: 'create', duplicates: 0, newBuys: 1 });
    const resultB = await service.confirm(userB, file);

    expect(resultB.totals.lotsCreated).toBe(1);
    expect(await lotsOf(userA)).toHaveLength(1);
    expect(await lotsOf(userB)).toHaveLength(1);
    expect(firstItem(await positionsOf(userB)).quantity).toBe('2.000000');
  });

  it('the preview writes nothing and flags derivatives as "price possibly unavailable"', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const plan = await service.preview(
      userId,
      csv(
        trade('BUY', DERIVATIVE, '100', '1.23', 3),
        trade('SELL', DERIVATIVE, '100', '1.5', 4),
        trade('BUY', ETF, '1', '100', 3),
      ),
    );

    expect(plan.positions.find((p) => p.isin === DERIVATIVE)).toMatchObject({
      action: 'create',
      newBuys: 1,
      newSells: 1,
      resultingQuantity: 0,
      isDerivative: true,
    });
    expect(plan.positions.find((p) => p.isin === ETF)?.isDerivative).toBe(false);
    expect(await positionsOf(userId)).toEqual([]);
    expect(await lotsOf(userId)).toEqual([]);
  });

  it('stores derivatives with the isDerivative flag and not the rest', async () => {
    const userId = await insertUser(db, 'a@example.com');
    await service.confirm(userId, csv(trade('BUY', DERIVATIVE, '100', '1.23', 3), trade('BUY', ETF, '1', '100', 3)));
    const rows = await positionsOf(userId);
    expect(rows.find((p) => p.ticker === DERIVATIVE)?.isDerivative).toBe(true);
    expect(rows.find((p) => p.ticker === ETF)?.isDerivative).toBe(false);
  });

  it('a rounding excess when selling everything leaves the position at 0 instead of failing', async () => {
    const userId = await insertUser(db, 'a@example.com');
    // 0.0000004 + 0.0000004 are stored as 0 + 0, but 1.0000004 + 1.0000004 = 2.000000 (6 dp)
    // while the sale of 2.0000009 rounds to 2.000001: 1 unit too many, within the tolerance.
    const result = await service.confirm(
      userId,
      csv(
        trade('BUY', ETF, '1.0000004', '10', 3),
        trade('BUY', ETF, '1.0000004', '10', 4),
        trade('SELL', ETF, '2.0000009', '11', 5),
      ),
    );
    expect(result.totals.failedPositions).toBe(0);
    expect(firstItem(await positionsOf(userId)).quantity).toBe('0.000000');
  });

  it('summarizes skipped rows by reason and passes on the warnings, with counts only', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const plan = await service.preview(
      userId,
      csv(
        trade('BUY', ETF, '1', '100', 3, { tax: '-0.30' }),
        trade('BUY', ETF, '1', '100', 4, { type: 'CARD_TRANSACTION', shares: '', price: '' }),
        trade('BUY', ETF, '1', '100', 5, { type: 'CARD_TRANSACTION', shares: '', price: '' }),
        trade('BUY', ETF, '1', '100', 6, { type: 'IPO_SUBSCRIPTION', shares: '', price: '' }),
      ),
    );
    expect(plan.skipped).toEqual([
      { reason: 'cash_movement', count: 2 },
      { reason: 'ipo_subscription', count: 1 },
    ]);
    expect(plan.warnings).toEqual([{ code: 'trade_tax_ignored', count: 1 }]);
  });

  it('two simultaneous confirms of the same file (double click, two tabs) create each trade once', async () => {
    // Two connections so both transactions really overlap (the default test DB has one).
    const concurrent = createTestDb({ max: 4 });
    try {
      const parallel = buildImportsService(concurrent.db);
      const userId = await insertUser(db, 'a@example.com');
      // Expected state derived from the file: 2 buys of 1 + 2 units -> 2 lots, 3 units held,
      // average (1 x 100 + 2 x 130) / 3 = 120.
      const file = csv(trade('BUY', ETF, '1', '100', 3), trade('BUY', ETF, '2', '130', 4));

      const results = await Promise.allSettled([parallel.confirm(userId, file), parallel.confirm(userId, file)]);

      expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
      expect(await lotsOf(userId)).toHaveLength(2);
      const held = await positionsOf(userId);
      expect(held).toHaveLength(1);
      expect(firstItem(held).quantity).toBe('3.000000');
      expect(Number(firstItem(held).avgPrice)).toBeCloseTo(120, 6);
    } finally {
      await concurrent.close();
    }
  });

  it('rejects non-Trade Republic files with a stable code', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const error = await service.preview(userId, 'a,b\n1,2\n').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'NOT_TRADE_REPUBLIC' });
  });
});

describe('ImportsService — income payments (Postgres integration)', () => {
  let db: Database;
  let close: () => Promise<void>;
  let service: ImportsService;

  beforeAll(() => {
    ({ db, close } = createTestDb());
    service = buildImportsService(db);
  });
  afterEach(() => resetDb(db));
  afterAll(() => close());

  const positionsOf = (userId: string) => db.select().from(positions).where(eq(positions.userId, userId));

  const interest = (date: string, amount: string, tax: string) =>
    trade('BUY', ETF, '', '', 1, {
      datetime: `${date}T22:00:00.000000Z`,
      date,
      category: 'CASH',
      type: 'INTEREST_PAYMENT',
      asset_class: '',
      name: '',
      symbol: '',
      shares: '',
      price: '',
      amount,
      tax,
    });

  it('the preview counts payments without writing them and the confirm stores them only once', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const file = csv(
      interest('2025-01-01', '1.48', ''),
      interest('2025-07-01', '1.50', '-0.29'),
      trade('BUY', ETF, '1', '100', 3),
    );

    const plan = await service.preview(userId, file);
    expect(plan.income).toEqual({ created: 2, duplicates: 0, reportedToAeat: 1 });
    expect(await db.select().from(incomeEvents)).toEqual([]);

    const first = await service.confirm(userId, file);
    expect(first.income).toEqual({ created: 2, duplicates: 0, reportedToAeat: 1 });
    const rows = await db.select().from(incomeEvents).orderBy(asc(incomeEvents.paidAt));
    expect(rows.map((r) => [r.kind, r.paidAt, r.gross, r.withholdingSpain, r.reportedToAeat, r.positionId])).toEqual([
      ['interest', '2025-01-01', '1.480000', '0.000000', false, null],
      ['interest', '2025-06-30', '1.500000', '0.290000', true, null],
    ]);
    expect(
      rows.every(
        (r) => r.userId === userId && r.source === 'trade_republic' && r.externalId?.startsWith('trade-republic:'),
      ),
    ).toBe(true);

    const again = await service.confirm(userId, file);
    expect(again.income).toEqual({ created: 0, duplicates: 2, reportedToAeat: 0 });
    expect(await db.select().from(incomeEvents)).toHaveLength(2);
  });

  it('links a dividend to the Trade Republic position of its ISIN, even one created in the same import', async () => {
    const userId = await insertUser(db, 'a@example.com');
    await service.confirm(
      userId,
      csv(
        trade('BUY', STOCK, '1', '100', 2),
        trade('BUY', STOCK, '', '', 9, {
          category: 'CASH',
          type: 'DIVIDEND',
          shares: '1',
          price: '',
          amount: '1.36',
          tax: '',
        }),
      ),
    );
    const position = firstItem(await positionsOf(userId));
    const [row] = await db.select().from(incomeEvents);
    expect(row).toMatchObject({ kind: 'dividend', isin: STOCK, positionId: position.id, gross: '1.360000' });
  });

  it("stores the broker's asset class on positions, including those that did not have it", async () => {
    const FIRST_ETF_ID = '00000000-0000-0000-0000-00000000e7f1';
    const FIRST_DERIVATIVE_ID = '00000000-0000-0000-0000-00000000de71';
    const userId = await insertUser(db, 'a@example.com');
    await service.confirm(
      userId,
      csv(
        trade('BUY', ETF, '1', '100', 1, { transaction_id: FIRST_ETF_ID }),
        trade('BUY', DERIVATIVE, '1', '10', 1, { transaction_id: FIRST_DERIVATIVE_ID }),
      ),
    );
    await db.update(positions).set({ assetClass: null });
    // The same file again: no new trades, but the asset class gets filled in.
    await service.confirm(
      userId,
      csv(
        trade('BUY', ETF, '1', '100', 1, { transaction_id: FIRST_ETF_ID }),
        trade('BUY', DERIVATIVE, '1', '10', 1, { transaction_id: FIRST_DERIVATIVE_ID }),
      ),
    );

    const byTicker = new Map((await positionsOf(userId)).map((p) => [p.ticker, p.assetClass]));
    expect(byTicker.get(ETF)).toBe('fund');
    expect(byTicker.get(DERIVATIVE)).toBe('derivative');
  });

  it("one user's payments do not clash with the same ids from another user", async () => {
    const a = await insertUser(db, 'a@example.com');
    const b = await insertUser(db, 'b@example.com');
    const file = csv(interest('2025-01-01', '1.48', ''));
    await service.confirm(a, file);
    expect((await service.confirm(b, file)).income.created).toBe(1);
  });
});
