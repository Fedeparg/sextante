import postgres from 'postgres';
import { inject } from 'vitest';

/**
 * One database per Vitest worker, cloned from the migrated template that `global-setup.ts`
 * prepares. Workers run test files in parallel, each against its own database, so a file
 * still only sees its own rows (and `resetDb` still empties every table between tests).
 *
 * `VITEST_POOL_ID` is stable for a worker and unique among the workers running at the same
 * time (1…maxWorkers), so two files that run concurrently never share a database.
 */
function workerDatabaseName(): string {
  const poolId = process.env.VITEST_POOL_ID ?? '1';
  if (!/^\d+$/.test(poolId)) throw new Error(`Unexpected VITEST_POOL_ID: ${poolId}`);
  return `test_worker_${poolId}`;
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** URL of this worker's database: what every test connects to (never the template). */
export function testDatabaseUrl(): string {
  return withDatabase(inject('templateDatabaseUrl'), workerDatabaseName());
}

/**
 * Creates this worker's database from the template if it does not exist yet. Runs before
 * every test file (`setupFiles`); after the first file of a worker it is a single lookup.
 *
 * The clones are serialised with an advisory lock: `CREATE DATABASE … TEMPLATE` fails if
 * another session is touching the template, and two workers cloning at once is the one
 * case that could happen here.
 */
export async function ensureWorkerDatabase(): Promise<void> {
  const template = new URL(inject('templateDatabaseUrl')).pathname.slice(1);
  const name = workerDatabaseName();
  const admin = postgres(withDatabase(inject('templateDatabaseUrl'), 'postgres'), { max: 1, onnotice: () => {} });
  try {
    await admin`select pg_advisory_lock(hashtext('sextante-test-clone'))`;
    try {
      const existing = await admin`select 1 from pg_database where datname = ${name}`;
      if (existing.length === 0) {
        await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE "${template.replaceAll('"', '""')}"`);
      }
    } finally {
      await admin`select pg_advisory_unlock(hashtext('sextante-test-clone'))`;
    }
  } finally {
    await admin.end({ timeout: 5 });
  }
}
