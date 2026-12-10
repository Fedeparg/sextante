import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { firstItem } from '@sextante/core/arrays';
import { SESSION_COOKIE } from '@sextante/core/contracts';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from './db/database.module.js';
import {
  incomeEvents,
  oauthClients,
  oauthGrants,
  portfolioSnapshots,
  positionLots,
  positions,
  savedScenarios,
  savingsPendingBalances,
} from './db/schema.js';
import { createHttpApp } from './http-app.js';
import { createTestDb, insertUser, resetDb } from '../test/db.js';
import { disableStartupBackfill, waitForStartupJobs } from '../test/startup-jobs.js';
import { testDatabaseUrl } from '../test/worker-db.js';

/**
 * Authorization at the REST boundary, over HTTP against the full app. The service tests prove
 * isolation when they are handed a `userId`; these prove the controllers take that id from the
 * session and nowhere else, and that no data route ships without the guard.
 *
 * `AppModule` is imported lazily: `ConfigModule.forRoot({ validate })` validates the environment
 * when the module is evaluated, and the environment is set in `beforeAll`.
 */
const loadAppModule = async () => (await import('./app.module.js')).AppModule;

const SECRET = 'test-secret-for-rest-isolation';
const MARKER = 'SECRETB';
/** Distinctive amount for the endpoints that only return numbers. */
const PROBE_AMOUNT = '4242.42';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let nextClientIp = 1;

describe('REST authorization (HTTP)', () => {
  const original = { ...process.env };
  let app: NestExpressApplication;
  let api: string;
  let db: Database;
  let closeDb: () => Promise<void>;
  let idA: string;
  let idB: string;
  let cookieA: string;

  /**
   * Request from a fresh client IP: the global throttler (100 req/min per IP) would otherwise make
   * the later requests of this file answer 429 instead of the status under test.
   */
  const call = (method: string, path: string, options: { cookie?: string; body?: unknown } = {}): Promise<Response> =>
    fetch(`${api}${path}`, {
      method,
      headers: {
        'X-Forwarded-For': `10.1.${Math.floor(nextClientIp / 250)}.${(nextClientIp++ % 250) + 1}`,
        ...(options.cookie ? { Cookie: `${SESSION_COOKIE}=${options.cookie}` } : {}),
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

  type SeededB = { positionId: string; lotId: string; incomeId: string; scenarioId: string };

  const seedUserB = async (): Promise<SeededB> => {
    const position = firstItem(
      await db
        .insert(positions)
        .values({ userId: idB, ticker: MARKER, name: MARKER, quantity: '2', avgPrice: '100', broker: MARKER })
        .returning({ id: positions.id }),
    );
    const lot = firstItem(
      await db
        .insert(positionLots)
        .values({
          userId: idB,
          positionId: position.id,
          kind: 'buy',
          quantity: '2',
          price: '100',
          tradedAt: '2025-01-02',
        })
        .returning({ id: positionLots.id }),
    );
    const income = firstItem(
      await db
        .insert(incomeEvents)
        .values({
          userId: idB,
          positionId: position.id,
          kind: 'dividend',
          paidAt: '2025-08-06',
          gross: '7',
          name: MARKER,
          source: 'manual',
        })
        .returning({ id: incomeEvents.id }),
    );
    const scenario = firstItem(
      await db
        .insert(savedScenarios)
        .values({ userId: idB, slug: 'fire', name: MARKER, inputs: { note: MARKER } })
        .returning({ id: savedScenarios.id }),
    );
    // A realised sale, a pending balance, a history point and a connected app, so every list
    // endpoint has B data that could leak.
    await db.insert(positionLots).values({
      userId: idB,
      positionId: position.id,
      kind: 'sell',
      quantity: '1',
      price: '150',
      tradedAt: '2025-06-02',
    });
    await db
      .insert(savingsPendingBalances)
      .values({ userId: idB, originYear: 2024, kind: 'gains', amount: PROBE_AMOUNT });
    await db.insert(portfolioSnapshots).values({
      userId: idB,
      date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      invested: PROBE_AMOUNT,
      marketValue: PROBE_AMOUNT,
      valuedPositions: 1,
      totalPositions: 1,
      fxRates: { USD: 1, EUR: 1.1 },
    });
    await db
      .insert(oauthClients)
      .values({ clientId: 'app-b', data: { client_id: 'app-b', client_name: MARKER, redirect_uris: [] } });
    await db.insert(oauthGrants).values({ userId: idB, clientId: 'app-b', scopes: ['portfolio:read'] });
    return { positionId: position.id, lotId: lot.id, incomeId: income.id, scenarioId: scenario.id };
  };

  /** Everything B owns, to prove that a rejected request changed nothing. */
  const stateOfB = async (): Promise<unknown> => ({
    positions: await db.select().from(positions).where(eq(positions.userId, idB)),
    lots: await db.select().from(positionLots).where(eq(positionLots.userId, idB)),
    income: await db.select().from(incomeEvents).where(eq(incomeEvents.userId, idB)),
    scenarios: await db.select().from(savedScenarios).where(eq(savedScenarios.userId, idB)),
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl();
    process.env.JWT_SECRET = SECRET;
    process.env.EMAIL_TRANSPORT = 'dev';
    process.env.EMAIL_FROM = 'Sextante <no-reply@example.test>';
    process.env.APP_URL = 'https://sextante.example.test';
    // The crons must not deadlock with `resetDb`'s TRUNCATE (see imports.controller.test).
    process.env.PRICE_REFRESH_CRON = '0 0 4 1 1 *';
    process.env.PRICE_INTRADAY_CRON = 'off';

    ({ db, close: closeDb } = createTestDb());
    disableStartupBackfill();
    // The production middleware stack (same-origin check, JSON-only body parser), without MCP.
    app = await createHttpApp(await loadAppModule(), { abortOnError: false, logger: false });
    app.set('trust proxy', 1);
    await app.listen(0, '127.0.0.1');
    api = `${await app.getUrl()}/api`;
    await waitForStartupJobs(app);
  });

  beforeEach(async () => {
    await resetDb(db);
    idA = await insertUser(db, 'a@example.com');
    idB = await insertUser(db, 'b@example.com');
    cookieA = await new JwtService({ secret: SECRET }).signAsync({ sub: idA, email: 'a@example.com' });
  });

  afterAll(async () => {
    await app.close();
    await resetDb(db);
    await closeDb();
    process.env = original;
  });

  /**
   * Every route behind the session guard, as declared in the controllers (`:param` placeholders).
   * The next test checks this list against the app's real route table, so a new route must be
   * added here or to `PUBLIC_ROUTES`: shipping an unguarded data route becomes a visible decision.
   */
  const GUARDED_ROUTES = [
    'GET /auth/me',
    'DELETE /auth/account',
    'POST /auth/sessions/revoke',
    'GET /auth/account/export',
    'GET /account/connections',
    'DELETE /account/connections/:clientId',
    'GET /account/notifications',
    'PATCH /account/notifications',
    'GET /positions',
    'POST /positions',
    'GET /positions/lots',
    'POST /positions/:id/combine',
    'PATCH /positions/:id',
    'DELETE /positions/:id',
    'GET /positions/:positionId/lots',
    'POST /positions/:positionId/lots',
    'PATCH /positions/:positionId/lots/:lotId',
    'DELETE /positions/:positionId/lots/:lotId',
    'POST /positions/:positionId/transfers',
    'GET /income',
    'POST /income',
    'POST /income/resolve-dividends',
    'PATCH /income/:id',
    'DELETE /income/:id',
    'GET /scenarios',
    'POST /scenarios',
    'PATCH /scenarios/:id',
    'DELETE /scenarios/:id',
    'GET /tax-return/:year',
    'GET /tax-return/pending-balances',
    'PUT /tax-return/pending-balances',
    'GET /portfolio/history',
    'POST /imports/trade-republic/preview',
    'POST /imports/degiro/confirm',
    'POST /imports/degiro/preview',
    'POST /imports/trade-republic/confirm',
    'GET /prices',
    'GET /prices/fx',
    'POST /prices/refresh',
    'GET /instruments/search',
    'GET /fx/reference-rates',
    'GET /oauth/consent/client/:clientId',
    'POST /oauth/consent',
  ];

  /** Routes that are public on purpose: login, health, donations and the unsubscribe link. */
  const PUBLIC_ROUTES = [
    'POST /auth/request',
    // Magic-link preview: authorised by the link token in the body, like verify; it never redeems it.
    'POST /auth/link',
    'POST /auth/verify',
    'POST /auth/logout',
    'GET /health',
    'GET /donations/status',
    'POST /donations/checkout',
    'POST /notifications/unsubscribe',
  ];

  it('the route table has no route outside the guarded and public lists', () => {
    type Layer = { route?: { path: string; methods: Record<string, boolean> } };
    const { router } = app.getHttpAdapter().getInstance() as { router: { stack: Layer[] } };
    const registered = router.stack.flatMap(({ route }) =>
      route
        ? Object.keys(route.methods)
            .filter((method) => method !== '_all')
            .map((method) => `${method.toUpperCase()} ${route.path.replace(/^\/api/, '')}`)
        : [],
    );

    expect([...new Set(registered)].sort()).toEqual([...GUARDED_ROUTES, ...PUBLIC_ROUTES].sort());
  });

  it.each(GUARDED_ROUTES)('%s answers 401 without a session', async (route) => {
    const [method = '', pattern = ''] = route.split(' ');
    // Any id will do: the guard runs before the handler looks anything up.
    expect((await call(method, pattern.replace(/:\w+/g, UNKNOWN_ID))).status).toBe(401);
  });

  // Every path below also appears (as a pattern) in GUARDED_ROUTES, so a typo would answer 404
  // there and fail the 401 test: the 404s here are the handlers' answer, not an unknown route.
  it.each([
    ['PATCH', (b: SeededB) => `/positions/${b.positionId}`, { name: 'hijacked' }],
    ['POST', (b: SeededB) => `/positions/${b.positionId}/combine`, { quantity: 1, avgPrice: 1 }],
    ['DELETE', (b: SeededB) => `/positions/${b.positionId}`, undefined],
    ['GET', (b: SeededB) => `/positions/${b.positionId}/lots`, undefined],
    [
      'POST',
      (b: SeededB) => `/positions/${b.positionId}/lots`,
      { kind: 'buy', quantity: 1, price: 1, tradedAt: '2026-01-05' },
    ],
    ['PATCH', (b: SeededB) => `/positions/${b.positionId}/lots/${b.lotId}`, { quantity: 9 }],
    ['DELETE', (b: SeededB) => `/positions/${b.positionId}/lots/${b.lotId}`, undefined],
    [
      'POST',
      (b: SeededB) => `/positions/${b.positionId}/transfers`,
      { toPositionId: UNKNOWN_ID, quantity: 1, receivedQuantity: 1, tradedAt: '2026-01-05' },
    ],
    ['PATCH', (b: SeededB) => `/income/${b.incomeId}`, { gross: 999 }],
    ['DELETE', (b: SeededB) => `/income/${b.incomeId}`, undefined],
    ['PATCH', (b: SeededB) => `/scenarios/${b.scenarioId}`, { name: 'hijacked' }],
    ['DELETE', (b: SeededB) => `/scenarios/${b.scenarioId}`, undefined],
  ] as const)('%s on another user resource answers 404 and changes nothing', async (method, pathFor, body) => {
    const seeded = await seedUserB();
    const before = await stateOfB();

    const res = await call(method, pathFor(seeded), { cookie: cookieA, body });

    // 404, not 403: an id of someone else must be indistinguishable from one that does not exist.
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain(MARKER);
    expect(await stateOfB()).toEqual(before);
  });

  it.each([
    ['/positions', MARKER],
    // Lots carry no ticker: B's position id is what would leak.
    ['/positions/lots', (b: SeededB) => b.positionId],
    ['/income', MARKER],
    ['/scenarios', MARKER],
    ['/tax-return/2025', MARKER],
    ['/tax-return/pending-balances', PROBE_AMOUNT],
    ['/portfolio/history', PROBE_AMOUNT],
    ['/auth/account/export', MARKER],
    ['/account/connections', MARKER],
  ] as const)('GET %s as A shows nothing of B, even with a forged ?userId=', async (path, probeFor) => {
    const seeded = await seedUserB();
    const probe = typeof probeFor === 'string' ? probeFor : probeFor(seeded);
    const cookieB = await new JwtService({ secret: SECRET }).signAsync({ sub: idB, email: 'b@example.com' });

    const plain = await call('GET', path, { cookie: cookieA });
    expect(plain.status).toBe(200);
    const plainText = await plain.text();
    expect(plainText).not.toContain(probe);
    expect(plainText).not.toContain(seeded.positionId);

    // A strict query schema may reject the unknown parameter (400); either way B's data never comes back.
    const forged = await call('GET', `${path}?userId=${idB}`, { cookie: cookieA });
    expect([200, 400]).toContain(forged.status);
    const forgedText = await forged.text();
    expect(forgedText).not.toContain(probe);
    expect(forgedText).not.toContain(seeded.positionId);

    // Positive control: B does see that data on the same route, so its absence for A means something.
    expect(await (await call('GET', path, { cookie: cookieB })).text()).toContain(probe);
  });

  it("a fund transfer into another user's position answers 404 and moves nothing", async () => {
    const seeded = await seedUserB();
    const before = await stateOfB();
    const mine = firstItem(
      await db
        .insert(positions)
        .values({ userId: idA, ticker: 'FUNDA', quantity: '2', avgPrice: '10', assetClass: 'fund' })
        .returning({ id: positions.id }),
    );
    await db
      .insert(positionLots)
      .values({ userId: idA, positionId: mine.id, kind: 'buy', quantity: '2', price: '10', tradedAt: '2025-01-02' });

    const res = await call('POST', `/positions/${mine.id}/transfers`, {
      cookie: cookieA,
      body: { toPositionId: seeded.positionId, quantity: 1, receivedQuantity: 1, tradedAt: '2026-01-05' },
    });

    expect(res.status).toBe(404);
    expect(await stateOfB()).toEqual(before);
    expect(await db.select().from(positionLots).where(eq(positionLots.positionId, mine.id))).toHaveLength(1);
  });

  it('a forged userId in the body neither creates nor moves data for another user', async () => {
    await seedUserB();
    const before = await stateOfB();

    const res = await call('POST', '/positions', {
      cookie: cookieA,
      body: { ticker: 'VWCE', quantity: 1, avgPrice: 1, userId: idB },
    });

    // The DTOs are strict objects: an unknown field is a 400, so nothing is written at all.
    expect(res.status).toBe(400);
    expect(await stateOfB()).toEqual(before);
    expect(await db.select().from(positions).where(eq(positions.ticker, 'VWCE'))).toEqual([]);
  });
});
