import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type {
  ImportBlockedInstrument,
  ImportedIncome,
  ImportedTrade,
  ImportFailureCode,
  ImportIncomeSummary,
  ImportParseResult,
  ImportPlan,
  ImportPlanPosition,
  ImportSkipReason,
  SkippedSummary,
} from '@sextante/core/imports/types';

import { DRIZZLE, type Database } from '../db/database.module.js';
import { positionLots, positions, type Position, type PositionLot } from '../db/schema.js';
import { IncomeService } from '../income/income.service.js';
import { aggregateLots, LotAggregateError } from '../positions/lot-aggregate.js';
import { brokerEquals } from '../positions/position-access.js';
import type { BrokerImport } from './brokers.js';
import { externalIdOf, incomeExternalIdOf, sum, type InstrumentGroup } from './trade-import.model.js';
import { findImportedIds } from './imported-ids.js';

/** Cap on distinct ISINs: a real export has dozens; prevents a huge `IN (...)` from a malicious file. */
const MAX_INSTRUMENTS = 2_000;

/** The file's instruments, already split into new/duplicate, with their position at that broker if any. */
export type LoadedInstruments = {
  groups: InstrumentGroup[];
  /** Existing position by ISIN. */
  existing: Map<string, Position>;
};

/**
 * READ side of a broker import: groups the trades by ISIN, separates what was already imported
 * and computes the preview (what the confirm would do) without writing anything. The confirm
 * reuses `loadInstruments` to start from exactly the same split.
 */
@Injectable()
export class TradeImportPlanner {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly income: IncomeService,
  ) {}

  /** Import plan: which positions are created or extended, with what result, and which payments go in. */
  async plan(userId: string, parsed: ImportParseResult, broker: BrokerImport): Promise<ImportPlan> {
    const { groups, existing } = await this.loadInstruments(userId, parsed.trades, broker);
    const lotsByPosition = await this.selectLotsByPosition([...existing.values()]);

    const planned: ImportPlanPosition[] = [];
    for (const group of groups) {
      const current = existing.get(group.isin);
      const currentLots = current ? (lotsByPosition.get(current.id) ?? []) : [];
      // An existing position in another currency cannot take these trades (amounts would mix).
      const simulation =
        current && current.currency !== group.currency
          ? ({ ok: false, failure: 'CURRENCY_MISMATCH' } as const)
          : simulate(currentLots, group.fresh);

      planned.push({
        isin: group.isin,
        name: group.name,
        assetClass: group.assetClass,
        currency: group.currency,
        action: current ? 'extend' : 'create',
        newBuys: group.fresh.filter((trade) => trade.kind === 'buy').length,
        newSells: group.fresh.filter((trade) => trade.kind === 'sell').length,
        duplicates: group.duplicates,
        currentQuantity: current ? Number(current.quantity) : 0,
        resultingQuantity: simulation.ok ? Number(simulation.quantity) : null,
        resultingAvgPrice: simulation.ok && Number(simulation.quantity) > 0 ? Number(simulation.avgPrice) : null,
        blockedBy: simulation.ok ? null : simulation.failure,
        isDerivative: group.assetClass === 'derivative',
      });
    }

    // Instruments the parser left out whole: shown with their reason, never half imported.
    const held = await this.findExistingPositions(
      userId,
      parsed.blocked.map((item) => item.isin),
      broker,
    );
    planned.push(...parsed.blocked.map((item) => blockedPlanRow(item, held.get(item.isin))));

    return {
      broker: broker.broker,
      positions: planned,
      totals: {
        newLots: sum(planned.map((p) => p.newBuys + p.newSells)),
        duplicates: sum(planned.map((p) => p.duplicates)),
      },
      income: await this.planIncome(userId, parsed.income, broker),
      skipped: summarizeSkipped(parsed),
      warnings: parsed.warnings,
    };
  }

  /**
   * Groups the trades by ISIN (separating what was already imported) and loads the broker's
   * positions of those ISINs in a single query, instead of one (or two) per instrument.
   */
  async loadInstruments(
    userId: string,
    trades: readonly ImportedTrade[],
    broker: BrokerImport,
  ): Promise<LoadedInstruments> {
    const groups = await this.groupByInstrument(userId, trades, broker);
    return {
      groups,
      existing: await this.findExistingPositions(
        userId,
        groups.map((group) => group.isin),
        broker,
      ),
    };
  }

  /** Which income payments from the file would be created. */
  private async planIncome(
    userId: string,
    items: readonly ImportedIncome[],
    broker: BrokerImport,
  ): Promise<ImportIncomeSummary> {
    const idOf = (item: ImportedIncome) => incomeExternalIdOf(broker, item);
    const known = await this.income.findImportedIds(userId, items.map(idOf));
    const fresh = items.filter((item) => !known.has(idOf(item)));
    return {
      created: fresh.length,
      duplicates: items.length - fresh.length,
      reportedToAeat: fresh.filter((item) => item.reportedToAeat).length,
    };
  }

  /** Groups by ISIN and separates what was already imported from what is new. */
  private async groupByInstrument(
    userId: string,
    trades: readonly ImportedTrade[],
    broker: BrokerImport,
  ): Promise<InstrumentGroup[]> {
    const isins = new Set(trades.map((trade) => trade.isin));
    if (isins.size > MAX_INSTRUMENTS) {
      throw new BadRequestException({
        code: 'TOO_MANY_INSTRUMENTS',
        message: 'El fichero tiene demasiados instrumentos distintos',
      });
    }

    const idOf = (trade: ImportedTrade) => externalIdOf(broker, trade);
    const known = await findImportedIds(this.db, positionLots, userId, trades.map(idOf));
    const groups = new Map<string, InstrumentGroup>();
    for (const trade of trades) {
      const group = groups.get(trade.isin) ?? {
        isin: trade.isin,
        name: trade.name,
        assetClass: trade.assetClass,
        currency: trade.currency,
        fresh: [],
        duplicates: 0,
      };
      // Trades arrive sorted: the name and class of the LAST one are the current ones.
      group.name = trade.name || group.name;
      group.assetClass = trade.assetClass;
      if (known.has(idOf(trade))) group.duplicates++;
      else group.fresh.push(trade);
      groups.set(trade.isin, group);
    }
    return [...groups.values()];
  }

  private async findExistingPositions(
    userId: string,
    isins: readonly string[],
    broker: BrokerImport,
  ): Promise<Map<string, Position>> {
    if (isins.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(positions)
      .where(and(eq(positions.userId, userId), inArray(positions.ticker, [...isins]), brokerEquals(broker.broker)));
    return new Map(rows.map((row) => [row.ticker, row]));
  }

  private async selectLotsByPosition(existing: readonly Position[]): Promise<Map<string, PositionLot[]>> {
    const byPosition = new Map<string, PositionLot[]>();
    if (existing.length === 0) return byPosition;
    const rows = await this.db
      .select()
      .from(positionLots)
      .where(
        inArray(
          positionLots.positionId,
          existing.map((position) => position.id),
        ),
      )
      .orderBy(asc(positionLots.tradedAt), asc(positionLots.createdAt), asc(positionLots.id));
    for (const row of rows) {
      const list = byPosition.get(row.positionId);
      if (list) list.push(row);
      else byPosition.set(row.positionId, [row]);
    }
    return byPosition;
  }
}

/** Simulates the confirm with the same aggregate as the real recompute, so preview and result never disagree. */
function simulate(
  currentLots: readonly PositionLot[],
  fresh: readonly ImportedTrade[],
): { ok: true; quantity: string; avgPrice: string } | { ok: false; failure: ImportFailureCode } {
  const base = Date.now();
  try {
    const aggregate = aggregateLots([
      ...currentLots,
      ...fresh.map((trade, i) => ({
        id: trade.externalId,
        kind: trade.kind,
        quantity: trade.quantity,
        price: trade.price,
        tradedAt: trade.tradedAt,
        createdAt: new Date(base + i),
      })),
    ]);
    return { ok: true, quantity: aggregate.quantity, avgPrice: aggregate.avgPrice };
  } catch (error) {
    if (error instanceof LotAggregateError) {
      return { ok: false, failure: error.code === 'NEGATIVE_QUANTITY' ? 'NEGATIVE_QUANTITY' : 'OVERFLOW' };
    }
    throw error;
  }
}

/** Rows skipped from the file, grouped by reason (most frequent first). */
export function summarizeSkipped(parsed: ImportParseResult): SkippedSummary[] {
  const counts = new Map<ImportSkipReason, number>();
  for (const row of parsed.skipped) counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/** Plan row of an instrument the parser left out whole (`ImportParseResult.blocked`). */
function blockedPlanRow(item: ImportBlockedInstrument, held: Position | undefined): ImportPlanPosition {
  return {
    isin: item.isin,
    name: item.name,
    assetClass: held?.assetClass ?? null,
    currency: item.currency ?? held?.currency ?? '',
    action: held ? 'extend' : 'create',
    newBuys: 0,
    newSells: 0,
    duplicates: 0,
    currentQuantity: held ? Number(held.quantity) : 0,
    resultingQuantity: null,
    resultingAvgPrice: null,
    blockedBy: item.reason,
    isDerivative: false,
  };
}
