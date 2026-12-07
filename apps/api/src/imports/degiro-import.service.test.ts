import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '../db/database.module.js';
import { positionLots, positions } from '../db/schema.js';
import type { DividendResolutionService } from '../income/dividend-resolution.service.js';
import { IncomeService } from '../income/income.service.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { stub } from '../../test/factories.js';
import { buildPositionsStack, pricesStub } from '../../test/positions-stack.js';
import { DEGIRO_IMPORT } from './brokers.js';
import { ImportsService } from './imports.service.js';
import { PostImportTasks } from './post-import.tasks.js';
import { TradeImportPlanner } from './trade-import.planner.js';
import { TradeImportWriter } from './trade-import.writer.js';

/**
 * Synthetic DEGIRO export from the core tests (made-up values, real layout): 2 + 3 units of a EUR
 * ETF, then 10 bought and 5 sold of a USD stock. See `packages/core/src/imports/degiro.test.ts`.
 */
const FIXTURE = readFileSync(
  resolve(import.meta.dirname, '../../../../packages/core/src/imports/fixtures/degiro-transactions-es.synthetic.csv'),
  'utf8',
);
const ETF = 'ZZ0000000002';
const STOCK = 'ZZ0000000001';

const dividendsStub = stub<DividendResolutionService>({ resolvePending: () => Promise.resolve(0) });

function buildImportsService(db: Database): ImportsService {
  const events = new EventEmitter2();
  const income = new IncomeService(db);
  return new ImportsService(
    new TradeImportPlanner(db, income),
    new TradeImportWriter(db, buildPositionsStack(db).lots, income),
    new PostImportTasks(pricesStub, events, dividendsStub),
    events,
  );
}

describe('DEGIRO import (Postgres integration)', () => {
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

  const positionsOf = (userId: string) =>
    db.select().from(positions).where(eq(positions.userId, userId)).orderBy(asc(positions.ticker));
  const lotsOf = (userId: string) =>
    db
      .select()
      .from(positionLots)
      .where(eq(positionLots.userId, userId))
      .orderBy(asc(positionLots.tradedAt), asc(positionLots.createdAt));

  it('previews the positions it would create, writing nothing', async () => {
    const userId = await insertUser(db, 'a@example.com');

    const plan = await service.preview(userId, FIXTURE, DEGIRO_IMPORT);

    expect(plan.broker).toBe('DEGIRO');
    expect(plan.totals).toEqual({ newLots: 4, duplicates: 0 });
    // ETF: 2 + 3 at 120.50 = 5 units at 120.50. Stock: 10 bought at 100, 5 sold → 5 at 100.
    expect(plan.positions.map((p) => [p.isin, p.action, p.newBuys, p.newSells, p.resultingQuantity])).toEqual([
      [ETF, 'create', 2, 0, 5],
      [STOCK, 'create', 1, 1, 5],
    ]);
    // The average price is in each instrument's currency, so the preview must say which.
    expect(plan.positions.map((p) => [p.isin, p.currency])).toEqual([
      [ETF, 'EUR'],
      [STOCK, 'USD'],
    ]);
    expect(await positionsOf(userId)).toEqual([]);
  });

  it('creates DEGIRO positions in their currency, with the lots and their fees, and is idempotent', async () => {
    const userId = await insertUser(db, 'a@example.com');

    const first = await service.confirm(userId, FIXTURE, DEGIRO_IMPORT);
    expect(first.totals).toEqual({ lotsCreated: 4, duplicates: 0, failedPositions: 0 });

    expect((await positionsOf(userId)).map((p) => [p.ticker, p.broker, p.currency, p.assetClass, p.quantity])).toEqual([
      [STOCK, 'DEGIRO', 'USD', null, '5.000000'],
      [ETF, 'DEGIRO', 'EUR', null, '5.000000'],
    ]);
    const lots = await lotsOf(userId);
    // The USD buy: (2.29 + 1.00) EUR × 1.09 USD/EUR = 3.5861 USD of fees.
    expect(lots.find((l) => l.tradedAt === '2024-10-03')).toMatchObject({ kind: 'buy', fees: '3.586100' });
    expect(lots.every((l) => l.externalId?.startsWith('degiro:'))).toBe(true);

    // The same file again: nothing new.
    const again = await service.confirm(userId, FIXTURE, DEGIRO_IMPORT);
    expect(again.totals).toEqual({ lotsCreated: 0, duplicates: 4, failedPositions: 0 });
    expect(await lotsOf(userId)).toHaveLength(4);
  });

  it('an overlapping export only adds the executions it did not have', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const lines = FIXTURE.trim().split('\n');
    // First an export of 2024 only (the last three rows: the file is newest first).
    await service.confirm(userId, [lines[0], ...lines.slice(2)].join('\n'), DEGIRO_IMPORT);
    expect(await lotsOf(userId)).toHaveLength(3);

    const result = await service.confirm(userId, FIXTURE, DEGIRO_IMPORT);

    expect(result.totals).toEqual({ lotsCreated: 1, duplicates: 3, failedPositions: 0 });
    expect(await lotsOf(userId)).toHaveLength(4);
  });

  it('refuses a file with an unreadable row with its code and line, writing nothing', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const broken = FIXTURE.replace('03-10-2024', '31-02-2024');

    const failure = service.confirm(userId, broken, DEGIRO_IMPORT);

    await expect(failure).rejects.toBeInstanceOf(BadRequestException);
    await expect(failure).rejects.toMatchObject({ response: { code: 'INVALID_ROW', line: 3 } });
    expect(await positionsOf(userId)).toEqual([]);
  });

  it('lists an instrument it cannot import as blocked, with its reason, and imports the rest', async () => {
    const userId = await insertUser(db, 'a@example.com');
    const sek =
      '02-01-2024,09:00,EXAMPLE AB,ZZ0000000005,OMX,XSTO,10,"100,0000",SEK,"-1000,00",SEK,"-90,00","11,1111","-0,23","-1,00","-91,23",o-sek,';
    const file = `${FIXTURE.trimEnd()}\n${sek}\n`;

    const plan = await service.preview(userId, file, DEGIRO_IMPORT);
    expect(plan.positions.find((p) => p.isin === 'ZZ0000000005')).toMatchObject({
      name: 'EXAMPLE AB',
      currency: 'SEK',
      action: 'create',
      blockedBy: 'UNSUPPORTED_CURRENCY',
      resultingQuantity: null,
    });
    expect(plan.totals.newLots).toBe(4);

    const result = await service.confirm(userId, file, DEGIRO_IMPORT);
    expect(result.positions.find((p) => p.isin === 'ZZ0000000005')).toMatchObject({
      status: 'failed',
      failure: 'UNSUPPORTED_CURRENCY',
    });
    expect(result.totals).toEqual({ lotsCreated: 4, duplicates: 0, failedPositions: 1 });
    expect((await positionsOf(userId)).map((p) => p.ticker)).not.toContain('ZZ0000000005');
  });

  it('shows a blocked instrument the user already holds at DEGIRO as an extension, with its quantity', async () => {
    const userId = await insertUser(db, 'a@example.com');
    await db
      .insert(positions)
      .values({ userId, ticker: 'ZZ0000000005', quantity: '3', avgPrice: '1', broker: 'DEGIRO', currency: 'SEK' });
    const sek =
      '02-01-2024,09:00,EXAMPLE AB,ZZ0000000005,OMX,XSTO,10,"100,0000",SEK,"-1000,00",SEK,"-90,00","11,1111","-0,23","-1,00","-91,23",o-sek,';

    const plan = await service.preview(userId, `${FIXTURE.trimEnd()}\n${sek}\n`, DEGIRO_IMPORT);

    expect(plan.positions.find((p) => p.isin === 'ZZ0000000005')).toMatchObject({
      action: 'extend',
      currentQuantity: 3,
      currency: 'SEK',
      blockedBy: 'UNSUPPORTED_CURRENCY',
    });
  });

  it('refuses a Trade Republic export, and a DEGIRO one sent as Trade Republic', async () => {
    const userId = await insertUser(db, 'a@example.com');

    await expect(service.preview(userId, FIXTURE)).rejects.toMatchObject({
      response: { code: 'NOT_TRADE_REPUBLIC' },
    });
    await expect(service.preview(userId, '"datetime","date"\n"x","y"\n', DEGIRO_IMPORT)).rejects.toMatchObject({
      response: { code: 'NOT_DEGIRO' },
    });
  });

  it("blocks an instrument whose existing DEGIRO position is in another currency, and never touches another user's", async () => {
    const a = await insertUser(db, 'a@example.com');
    const b = await insertUser(db, 'b@example.com');
    await db
      .insert(positions)
      .values({ userId: a, ticker: STOCK, quantity: '0', avgPrice: '0', broker: 'DEGIRO', currency: 'EUR' });
    await db
      .insert(positions)
      .values({ userId: b, ticker: ETF, quantity: '0', avgPrice: '0', broker: 'DEGIRO', currency: 'EUR' });

    const plan = await service.preview(a, FIXTURE, DEGIRO_IMPORT);
    expect(plan.positions.find((p) => p.isin === STOCK)).toMatchObject({
      action: 'extend',
      blockedBy: 'CURRENCY_MISMATCH',
    });
    // B's ETF position is not A's: for A the ETF is new.
    expect(plan.positions.find((p) => p.isin === ETF)).toMatchObject({ action: 'create', blockedBy: null });

    const result = await service.confirm(a, FIXTURE, DEGIRO_IMPORT);
    expect(result.positions.find((p) => p.isin === STOCK)).toMatchObject({
      status: 'failed',
      failure: 'CURRENCY_MISMATCH',
    });
    expect(await lotsOf(b)).toEqual([]);
    expect((await positionsOf(b)).map((p) => p.quantity)).toEqual(['0.000000']);
  });
});
