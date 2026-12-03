import { and, eq, inArray } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '../db/database.module.js';
import type { incomeEvents, positionLots } from '../db/schema.js';

/** In batches: a large export must not produce an `IN (...)` with thousands of parameters. */
export const ID_BATCH_SIZE = 500;

/** `external_id`s, among the given ones, that the user has already imported into `table`. */
export async function findImportedIds(
  db: DatabaseOrTransaction,
  table: typeof positionLots | typeof incomeEvents,
  userId: string,
  externalIds: readonly string[],
): Promise<Set<string>> {
  const known = new Set<string>();
  for (let i = 0; i < externalIds.length; i += ID_BATCH_SIZE) {
    const rows = await db
      .select({ externalId: table.externalId })
      .from(table)
      .where(and(eq(table.userId, userId), inArray(table.externalId, externalIds.slice(i, i + ID_BATCH_SIZE))));
    for (const row of rows) if (row.externalId) known.add(row.externalId);
  }
  return known;
}
