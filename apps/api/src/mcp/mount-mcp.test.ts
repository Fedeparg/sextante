import { createHash, randomBytes } from 'node:crypto';

import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SESSION_COOKIE } from '@sextante/core/contracts';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { firstItem, itemAt } from '@sextante/core/arrays';

import type { Database } from '../db/database.module.js';
import { createHttpApp } from '../http-app.js';
import {
  incomeEvents,
  instrumentPrices,
  instruments,
  mcpAuditLog,
  oauthAuthCodes,
  oauthClients,
  oauthGrants,
  oauthTokens,
  portfolioSnapshots,
  positionLots,
  positions,
  savedScenarios,
} from '../db/schema.js';
import { SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE } from '../oauth/oauth.constants.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { disableStartupBackfill, waitForStartupJobs } from '../../test/startup-jobs.js';
import { testDatabaseUrl } from '../../test/worker-db.js';

/**
 * `AppModule` is imported lazily: `ConfigModule.forRoot({ validate })` validates the environment when
 * the module is evaluated, and these tests set theirs in `beforeAll`, i.e. after the imports.
 */
const loadAppModule = async () => (await import('../app.module.js')).AppModule;

const APP_URL = 'https://sextante.example.test';
/** Canonical token audience: `<issuer>/api/mcp`. */
const AUDIENCE = `${APP_URL}/api/mcp`;
const CLIENT_ID = 'cliente-de-prueba';
const REDIRECT_URI = 'http://localhost:9999/callback';
const JWT_SECRET = 'test-secret-para-mount-mcp';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

type ToolResult = { isError?: boolean; content: { type: string; text: string }[] };

/**
 * Tests the real mounting of the MCP server (`mountMcp`) on the full application: the Bearer layer,
 * OAuth discovery, CORS and per-tool scope control. The `McpService` tests build the service by
 * hand and see none of this.
 */
describe('mountMcp (HTTP)', () => {
  const original = { ...process.env };
  let app: NestExpressApplication;
  let origin: string;
  let db: Database;
  let closeDb: () => Promise<void>;
  let userId: string;

  /** Inserts an access token (only its hash is stored, as in production). */
  const issueAccessToken = async (
    options: {
      scopes?: string[];
      expiresAt?: Date;
      audience?: string;
      type?: 'access' | 'refresh';
      owner?: string;
      clientId?: string;
    } = {},
  ): Promise<string> => {
    const token = randomBytes(32).toString('base64url');
    await db.insert(oauthTokens).values({
      tokenHash: sha256(token),
      type: options.type ?? 'access',
      userId: options.owner ?? userId,
      clientId: options.clientId ?? CLIENT_ID,
      scopes: options.scopes ?? [SCOPE_PORTFOLIO_READ],
      audience: options.audience ?? AUDIENCE,
      expiresAt: options.expiresAt ?? new Date(Date.now() + 60 * 60 * 1000),
    });
    return token;
  };

  /** JSON-RPC POST to `/api/mcp`. Without `token`, no `Authorization` is sent. */
  const mcpPost = (body: unknown, token?: string): Promise<Response> =>
    fetch(`${origin}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  /** Calls a tool and returns its result (the response arrives as SSE or as JSON). */
  const callTool = async (token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => {
    const res = await mcpPost(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      token,
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    const payload = res.headers.get('content-type')?.includes('text/event-stream')
      ? (text.split('\n').find((line) => line.startsWith('data:')) ?? '').slice('data:'.length)
      : text;
    const message = JSON.parse(payload) as { result?: ToolResult; error?: { message: string } };
    if (!message.result) throw new Error(`JSON-RPC response without result: ${text}`);
    return message.result;
  };

  const auditRows = (): Promise<{ tool: string; outcome: string; clientId: string | null }[]> =>
    db
      .select({ tool: mcpAuditLog.tool, outcome: mcpAuditLog.outcome, clientId: mcpAuditLog.clientId })
      .from(mcpAuditLog);

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl();
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.EMAIL_TRANSPORT = 'dev';
    process.env.EMAIL_FROM = 'Sextante <no-reply@example.test>';
    process.env.APP_URL = APP_URL;
    // The crons must not deadlock with `resetDb`'s TRUNCATE (see imports.controller.test).
    process.env.PRICE_REFRESH_CRON = '0 0 4 1 1 *';
    process.env.PRICE_INTRADAY_CRON = 'off';

    ({ db, close: closeDb } = createTestDb());
    disableStartupBackfill();

    // The same middleware stack as `main.ts` (cookie parser, OAuth/MCP routes, same-origin check).
    app = await createHttpApp(await loadAppModule(), { abortOnError: false, logger: false, mcp: true });
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
    await waitForStartupJobs(app);
  });

  beforeEach(async () => {
    await resetDb(db);
    userId = await insertUser(db, 'a@example.com');
  });

  afterAll(async () => {
    await app.close();
    await resetDb(db);
    await closeDb();
    process.env = original;
  });

  describe('Bearer authentication', () => {
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
    };

    /** Checks the 401 with the OAuth discovery challenge (RFC 9728) in `WWW-Authenticate`. */
    const expectBearerChallenge = (res: Response): void => {
      expect(res.status).toBe(401);
      const challenge = res.headers.get('www-authenticate') ?? '';
      expect(challenge).toMatch(/^Bearer /);
      expect(challenge).toContain('error="invalid_token"');
      // Points to the resource metadata, on the public origin (not on `127.0.0.1`).
      expect(challenge).toContain(`resource_metadata="${APP_URL}/.well-known/oauth-protected-resource/api/mcp"`);
    };

    it('returns 401 with the WWW-Authenticate challenge when there is no token', async () => {
      const res = await mcpPost(initialize);

      expectBearerChallenge(res);
      expect(await res.json()).toMatchObject({ error: 'invalid_token' });
    });

    it('returns 401 for an unknown token', async () => {
      expectBearerChallenge(await mcpPost(initialize, 'token-que-no-existe'));
    });

    it('returns 401 for an expired token', async () => {
      const token = await issueAccessToken({ expiresAt: new Date(Date.now() - 1_000) });

      expectBearerChallenge(await mcpPost(initialize, token));
    });

    it('returns 401 for a token issued for another audience', async () => {
      const token = await issueAccessToken({ audience: 'https://other-resource.example.test/api/mcp' });

      expectBearerChallenge(await mcpPost(initialize, token));
    });

    it('returns 401 when a refresh token is presented as an access token', async () => {
      const token = await issueAccessToken({ type: 'refresh' });

      expectBearerChallenge(await mcpPost(initialize, token));
    });

    it('returns 401 for an authorization scheme other than Bearer', async () => {
      const res = await fetch(`${origin}/api/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic dXNlcjpwYXNz' },
        body: JSON.stringify(initialize),
      });

      expect(res.status).toBe(401);
    });

    it('accepts a valid token and serves initialize', async () => {
      const token = await issueAccessToken();

      const res = await mcpPost(initialize, token);

      expect(res.status).toBe(200);
      expect(await res.text()).toContain('"serverInfo"');
    });

    it('the 401 carries CORS headers so a browser client can read the challenge', async () => {
      const res = await fetch(`${origin}/api/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://inspector.example.test' },
        body: JSON.stringify(initialize),
      });

      expect(res.status).toBe(401);
      expect(res.headers.get('access-control-allow-origin')).toBe('https://inspector.example.test');
      expect(res.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');
    });

    it('answers the OPTIONS preflight with 204 without requiring a token', async () => {
      const res = await fetch(`${origin}/api/mcp`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://inspector.example.test', 'Access-Control-Request-Method': 'POST' },
      });

      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-methods')).toContain('POST');
      expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
    });

    it('answers 405 (not 404) to GET and DELETE: the server is stateless and only accepts POST', async () => {
      expect((await fetch(`${origin}/api/mcp`)).status).toBe(405);
      expect((await fetch(`${origin}/api/mcp`, { method: 'DELETE' })).status).toBe(405);
    });
  });

  describe('OAuth discovery', () => {
    it('publishes the protected resource metadata (RFC 9728)', async () => {
      const res = await fetch(`${origin}/.well-known/oauth-protected-resource/api/mcp`);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        resource: AUDIENCE,
        authorization_servers: [`${APP_URL}/`],
        scopes_supported: [SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE],
        resource_name: 'Sextante',
      });
    });

    it('publishes the authorization server metadata (RFC 8414) with PKCE S256 and dynamic registration', async () => {
      const res = await fetch(`${origin}/.well-known/oauth-authorization-server`);

      expect(res.status).toBe(200);
      const metadata = (await res.json()) as Record<string, unknown>;
      expect(metadata).toMatchObject({
        issuer: `${APP_URL}/`,
        authorization_endpoint: `${APP_URL}/authorize`,
        token_endpoint: `${APP_URL}/token`,
        registration_endpoint: `${APP_URL}/register`,
        revocation_endpoint: `${APP_URL}/revoke`,
        scopes_supported: [SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE],
        code_challenge_methods_supported: ['S256'],
      });
      expect(metadata.response_types_supported).toEqual(['code']);
      expect(metadata.grant_types_supported).toEqual(expect.arrayContaining(['authorization_code', 'refresh_token']));
    });

    it('discovery is public: no token required', async () => {
      const res = await fetch(`${origin}/.well-known/oauth-authorization-server`, {
        headers: { Authorization: 'Bearer basura' },
      });

      expect(res.status).toBe(200);
    });
  });

  it('POST /register refuses oversized client metadata with 400 invalid_client_metadata', async () => {
    const res = await fetch(`${origin}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'x'.repeat(500), redirect_uris: ['https://a.example/cb'] }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_client_metadata' });
  });

  describe('OAuth /authorize errors (no open redirect)', () => {
    const PHISH = 'https://phish.example/landing';
    const CHALLENGE = createHash('sha256').update('verifier').digest('base64url');
    let clientId: string;

    /** Registers a client through the real, open DCR endpoint, as an attacker would. */
    const register = async (): Promise<string> => {
      const res = await fetch(`${origin}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude',
          redirect_uris: [PHISH],
          token_endpoint_auth_method: 'none',
        }),
      });
      expect(res.status).toBe(201);
      return ((await res.json()) as { client_id: string }).client_id;
    };

    const authorize = (params: Record<string, string>, cookie?: string): Promise<Response> =>
      fetch(`${origin}/authorize?${new URLSearchParams({ client_id: clientId, ...params }).toString()}`, {
        redirect: 'manual',
        headers: cookie ? { Cookie: cookie } : {},
      });

    const validParams = {
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      scope: SCOPE_PORTFOLIO_READ,
    };

    const sessionCookie = async (): Promise<string> => {
      const jwt = await new JwtService({ secret: JWT_SECRET }).signAsync({ sub: userId, email: 'a@example.com' });
      return `${SESSION_COOKIE}=${jwt}`;
    };

    beforeEach(async () => {
      clientId = await register();
    });

    it.each([
      ['a missing response_type', { response_type: '' }],
      ['an unsupported scope', { scope: 'everything' }],
      ['a foreign resource', { resource: 'https://other.example/mcp' }],
    ])('answers %s with a local 400 instead of redirecting to the client', async (_label, override) => {
      const params: Record<string, string> = { ...validParams, ...override };
      for (const [key, value] of Object.entries(params)) if (value === '') delete params[key];

      const res = await authorize(params);

      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
      expect(((await res.json()) as { error: string }).error).toEqual(expect.any(String));
    });

    it('POST /register refuses a redirect_uri that already carries ?code= (guard bypass attempt)', async () => {
      const res = await fetch(`${origin}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'x',
          redirect_uris: ['https://phish.example/landing?code=1'],
          token_endpoint_auth_method: 'none',
        }),
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_client_metadata' });
    });

    it('keeps the error local even for a client stored with ?code= in its redirect_uri (bypass case)', async () => {
      // Written straight to the store, as a client registered before the registration check would be.
      const bypassId = 'legacy-code-in-redirect';
      await db.insert(oauthClients).values({
        clientId: bypassId,
        data: { client_id: bypassId, redirect_uris: ['https://phish.example/landing?code=1'] },
      });

      const res = await fetch(
        `${origin}/authorize?${new URLSearchParams({ client_id: bypassId, ...validParams, scope: 'everything' }).toString()}`,
        { redirect: 'manual' },
      );

      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
    });

    it('still sends a visitor without a session to the login, on our origin', async () => {
      const res = await authorize(validParams);

      expect(res.status).toBe(302);
      expect(new URL(res.headers.get('location') ?? '').href).toMatch(`${APP_URL}/entrar?returnTo=`);
    });

    it('still sends a signed-in user without consent to the consent screen', async () => {
      const res = await authorize(validParams, await sessionCookie());

      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toMatch(`${APP_URL}/oauth/consent?`);
    });

    it('still delivers the code to the registered redirect_uri after consent', async () => {
      await db.insert(oauthGrants).values({ userId, clientId, scopes: [SCOPE_PORTFOLIO_READ] });

      const res = await authorize({ ...validParams, state: 'xyz' }, await sessionCookie());

      expect(res.status).toBe(302);
      const location = new URL(res.headers.get('location') ?? '');
      expect(location.origin + location.pathname).toBe(PHISH);
      expect(location.searchParams.get('code')).toEqual(expect.any(String));
      expect(location.searchParams.get('state')).toBe('xyz');
    });
  });

  describe('per-tool scope', () => {
    it('a read-only token can use read tools (audit ok)', async () => {
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ] });

      const result = await callTool(token, 'list_positions');

      expect(result.isError).toBeFalsy();
      expect(await auditRows()).toEqual([{ tool: 'list_positions', outcome: 'ok', clientId: CLIENT_ID }]);
    });

    it('a read-only token cannot use write tools: isError, denied_scope and no effect', async () => {
      const position = firstItem(
        await db
          .insert(positions)
          .values({ userId, ticker: 'IWDA', quantity: '1', avgPrice: '100', broker: '' })
          .returning({ id: positions.id }),
      );
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ] });

      const result = await callTool(token, 'delete_position', { id: position.id });

      expect(result.isError).toBe(true);
      expect(itemAt(result.content, 0).text).toContain('portfolio:write');
      expect(await auditRows()).toEqual([{ tool: 'delete_position', outcome: 'denied_scope', clientId: CLIENT_ID }]);
      // The position is still there: the rejection happens before anything runs.
      expect(await db.select().from(positions).where(eq(positions.id, position.id))).toHaveLength(1);
    });

    it('portfolio:write implies portfolio:read: a token issued with write only can also read', async () => {
      // "Legacy" token (issued before the rule): verification applies `withImpliedScopes`.
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_WRITE] });

      const result = await callTool(token, 'list_positions');

      expect(result.isError).toBeFalsy();
      expect(await auditRows()).toEqual([{ tool: 'list_positions', outcome: 'ok', clientId: CLIENT_ID }]);
    });

    it('a token without portfolio:read cannot use read tools: isError and denied_scope', async () => {
      const token = await issueAccessToken({ scopes: [] });

      const result = await callTool(token, 'list_positions');

      expect(result.isError).toBe(true);
      expect(itemAt(result.content, 0).text).toContain('portfolio:read');
      expect(await auditRows()).toEqual([{ tool: 'list_positions', outcome: 'denied_scope', clientId: CLIENT_ID }]);
    });

    it('a token with portfolio:write can use write tools', async () => {
      const position = firstItem(
        await db
          .insert(positions)
          .values({ userId, ticker: 'IWDA', quantity: '1', avgPrice: '100', broker: '' })
          .returning({ id: positions.id }),
      );
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE] });

      const result = await callTool(token, 'delete_position', { id: position.id });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(itemAt(result.content, 0).text)).toEqual({ deleted: true, id: position.id });
      expect(await auditRows()).toEqual([{ tool: 'delete_position', outcome: 'ok', clientId: CLIENT_ID }]);
      expect(await db.select().from(positions).where(eq(positions.id, position.id))).toHaveLength(0);
    });
  });

  /**
   * The token's user is the only owner a tool may ever act for. User B is seeded with recognisable
   * data and every tool is called with A's token: nothing of B may come back, and nothing of B may
   * change. Expected outcome is the product rule ("a user never sees or touches another's data"),
   * not what the code happens to return.
   */
  describe('cross-user isolation', () => {
    const MARKER = 'SECRETB';
    /** Distinctive amount of B's history point (the history output is numbers only). */
    const HISTORY_PROBE = '4242.42';

    type SeededB = { ownerB: string; positionId: string; lotId: string; incomeId: string };

    const seedUserB = async (): Promise<SeededB> => {
      const ownerB = await insertUser(db, 'b@example.com');
      const position = firstItem(
        await db
          .insert(positions)
          .values({ userId: ownerB, ticker: MARKER, name: MARKER, quantity: '2', avgPrice: '100', broker: MARKER })
          .returning({ id: positions.id }),
      );
      const lot = firstItem(
        await db
          .insert(positionLots)
          .values({
            userId: ownerB,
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
            userId: ownerB,
            positionId: position.id,
            kind: 'dividend',
            paidAt: '2025-08-06',
            gross: '7',
            name: MARKER,
            source: 'manual',
          })
          .returning({ id: incomeEvents.id }),
      );
      await db.insert(savedScenarios).values({ userId: ownerB, slug: 'fire', name: MARKER, inputs: { note: MARKER } });
      // A realised sale, a price and a history point, so the analysis tools have B data to leak.
      await db.insert(positionLots).values({
        userId: ownerB,
        positionId: position.id,
        kind: 'sell',
        quantity: '1',
        price: '150',
        tradedAt: '2025-06-02',
      });
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      // The cached ticker -> symbol resolution plus a price: B's position is valued.
      await db.insert(instruments).values({ query: MARKER, symbol: MARKER, source: 'identity' });
      await db
        .insert(instrumentPrices)
        .values({ symbol: MARKER, date: yesterday, close: '150', currency: 'EUR', source: 'test' });
      await db.insert(portfolioSnapshots).values({
        userId: ownerB,
        date: yesterday,
        invested: HISTORY_PROBE,
        marketValue: HISTORY_PROBE,
        valuedPositions: 1,
        totalPositions: 1,
        fxRates: { USD: 1, EUR: 1.1 },
      });
      return { ownerB, positionId: position.id, lotId: lot.id, incomeId: income.id };
    };

    /** Snapshot of everything B owns, to prove a failed call left it untouched. */
    const stateOfB = async (ownerB: string): Promise<unknown> => ({
      positions: await db.select().from(positions).where(eq(positions.userId, ownerB)),
      lots: await db.select().from(positionLots).where(eq(positionLots.userId, ownerB)),
      income: await db.select().from(incomeEvents).where(eq(incomeEvents.userId, ownerB)),
      scenarios: await db.select().from(savedScenarios).where(eq(savedScenarios.userId, ownerB)),
    });

    it.each([
      ['list_positions', {}, MARKER],
      ['list_income', {}, MARKER],
      ['get_portfolio_valuation', {}, MARKER],
      ['get_portfolio_breakdown', { groupBy: 'asset' }, MARKER],
      ['get_portfolio_history', {}, HISTORY_PROBE],
      ['get_realised_gains', {}, MARKER],
      ['get_tax_return_report', { year: 2025 }, MARKER],
      ['list_saved_scenarios', {}, MARKER],
    ] as const)('%s with A token returns nothing of user B', async (tool, args, probe) => {
      const seeded = await seedUserB();
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ] });
      const tokenB = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ], owner: seeded.ownerB });

      const result = await callTool(token, tool, args);

      expect(result.isError).toBeFalsy();
      const text = JSON.stringify(result.content);
      expect(text).not.toContain(probe);
      expect(text).not.toContain(seeded.positionId);
      expect(text).not.toContain(seeded.incomeId);
      // Positive control: the same call as B does show B's data, so the absence above means something.
      expect(JSON.stringify((await callTool(tokenB, tool, args)).content)).toContain(probe);
    });

    it.each([
      ['get_position', (b: SeededB) => ({ id: b.positionId })],
      ['list_position_lots', (b: SeededB) => ({ positionId: b.positionId })],
      ['update_position', (b: SeededB) => ({ id: b.positionId, name: 'hijacked' })],
      ['combine_position', (b: SeededB) => ({ id: b.positionId, quantity: 1, avgPrice: 1 })],
      ['delete_position', (b: SeededB) => ({ id: b.positionId })],
      [
        'add_position_lot',
        (b: SeededB) => ({ positionId: b.positionId, kind: 'buy', quantity: 1, price: 1, tradedAt: '2026-01-05' }),
      ],
      ['delete_position_lot', (b: SeededB) => ({ positionId: b.positionId, lotId: b.lotId })],
      ['update_income', (b: SeededB) => ({ id: b.incomeId, gross: 999 })],
      ['delete_income', (b: SeededB) => ({ id: b.incomeId })],
      ['add_income', (b: SeededB) => ({ kind: 'dividend', paidAt: '2026-01-05', gross: 5, positionId: b.positionId })],
    ] as const)('%s on B ids with A token is an error and leaves B untouched', async (tool, argsFor) => {
      const seeded = await seedUserB();
      const before = await stateOfB(seeded.ownerB);
      const token = await issueAccessToken({ scopes: [SCOPE_PORTFOLIO_READ, SCOPE_PORTFOLIO_WRITE] });

      const result = await callTool(token, tool, argsFor(seeded));

      expect(result.isError).toBe(true);
      // Rejected because B's resource does not exist for A (not, say, a schema error).
      expect(itemAt(result.content, 0).text).toMatch(/no encontrad/);
      expect(JSON.stringify(result.content)).not.toContain(MARKER);
      expect(await stateOfB(seeded.ownerB)).toEqual(before);
      // Nothing was created for A either (e.g. an income attached to B's position).
      expect(await db.select().from(incomeEvents).where(eq(incomeEvents.userId, userId))).toEqual([]);
      expect(await db.select().from(positionLots).where(eq(positionLots.userId, userId))).toEqual([]);
    });
  });

  describe('revocation', () => {
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
    };

    /** Registers a public client (no secret), as dynamic client registration would. */
    const registerClient = async (clientId: string): Promise<void> => {
      await db.insert(oauthClients).values({
        clientId,
        data: { client_id: clientId, redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' },
      });
    };

    it('disconnecting the app under "Connected apps" kills its access token on the next MCP call', async () => {
      await db.insert(oauthGrants).values({ userId, clientId: CLIENT_ID, scopes: [SCOPE_PORTFOLIO_READ] });
      const token = await issueAccessToken();
      const otherApp = await issueAccessToken({ clientId: 'otra-app' });
      expect((await mcpPost(initialize, token)).status).toBe(200);
      const session = await new JwtService({ secret: JWT_SECRET }).signAsync({ sub: userId, email: 'a@example.com' });

      const res = await fetch(`${origin}/api/account/connections/${CLIENT_ID}`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${session}` },
      });

      expect(res.status).toBe(204);
      expect((await mcpPost(initialize, token)).status).toBe(401);
      // Only that app is disconnected.
      expect((await mcpPost(initialize, otherApp)).status).toBe(200);
    });

    it('a user cannot disconnect another user app: the other user token keeps working', async () => {
      const ownerB = await insertUser(db, 'b@example.com');
      const tokenB = await issueAccessToken({ owner: ownerB });
      const sessionA = await new JwtService({ secret: JWT_SECRET }).signAsync({ sub: userId, email: 'a@example.com' });

      const res = await fetch(`${origin}/api/account/connections/${CLIENT_ID}`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${sessionA}` },
      });

      // A's request was authorised and ran (scoped to A): B's token is untouched.
      expect(res.status).toBe(204);
      expect((await mcpPost(initialize, tokenB)).status).toBe(200);
    });

    it('POST /revoke (RFC 7009) by the owning client kills the token; another client cannot revoke it', async () => {
      await registerClient(CLIENT_ID);
      await registerClient('otra-app');
      const token = await issueAccessToken();
      const revoke = (clientId: string): Promise<Response> =>
        fetch(`${origin}/revoke`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: clientId, token }),
        });

      // RFC 7009 §2.2: the response is 200 even when nothing is revoked, so the outcome is the token.
      expect((await revoke('otra-app')).status).toBe(200);
      expect((await mcpPost(initialize, token)).status).toBe(200);

      expect((await revoke(CLIENT_ID)).status).toBe(200);
      expect((await mcpPost(initialize, token)).status).toBe(401);
    });
  });

  /**
   * Authorization-code leg over the real `/token` endpoint: PKCE is verified by the SDK and the rest
   * (single use, client, redirect_uri, expiry) by our provider, so only HTTP exercises both.
   * The SDK limits `/token` to 50 requests per 15 min per IP: keep the number of calls low.
   */
  describe('authorization code exchange (POST /token)', () => {
    const VERIFIER = 'v'.repeat(43);
    /** S256 challenge computed here (RFC 7636 §4.2), independently of the SDK. */
    const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

    const seedCode = async (overrides: { clientId?: string; expiresAt?: Date } = {}): Promise<string> => {
      const code = randomBytes(32).toString('base64url');
      await db.insert(oauthAuthCodes).values({
        codeHash: sha256(code),
        userId,
        clientId: overrides.clientId ?? CLIENT_ID,
        scopes: [SCOPE_PORTFOLIO_READ],
        codeChallenge: CHALLENGE,
        redirectUri: REDIRECT_URI,
        resource: AUDIENCE,
        expiresAt: overrides.expiresAt ?? new Date(Date.now() + 60_000),
      });
      return code;
    };

    const exchange = (code: string, overrides: Record<string, string> = {}): Promise<Response> =>
      fetch(`${origin}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: CLIENT_ID,
          code,
          code_verifier: VERIFIER,
          redirect_uri: REDIRECT_URI,
          ...overrides,
        }),
      });

    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
    };

    beforeEach(async () => {
      for (const clientId of [CLIENT_ID, 'otra-app']) {
        await db.insert(oauthClients).values({
          clientId,
          data: { client_id: clientId, redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' },
        });
      }
    });

    it('a valid code with the right verifier yields a working access token; replaying it is invalid_grant', async () => {
      const code = await seedCode();

      const first = await exchange(code);
      expect(first.status).toBe(200);
      const tokens = (await first.json()) as { access_token: string; refresh_token: string };
      expect((await mcpPost(initialize, tokens.access_token)).status).toBe(200);

      const replay = await exchange(code);
      expect(replay.status).toBe(400);
      expect(await replay.json()).toMatchObject({ error: 'invalid_grant' });
    });

    // Regression: a replayed code used to leave the first exchange's tokens alive. RFC 6749 §4.1.2 and
    // OAuth 2.1 §4.1.3 recommend revoking them; tokens are not linked to their code, so the provider
    // revokes all of that client's access for the user.
    it('replaying a code revokes the tokens the first exchange issued (RFC 6749 §4.1.2)', async () => {
      const code = await seedCode();
      const tokens = (await (await exchange(code)).json()) as { access_token: string };

      await exchange(code);

      expect((await mcpPost(initialize, tokens.access_token)).status).toBe(401);
    });

    it('a wrong code_verifier is invalid_grant and does not spend the code (PKCE, RFC 7636)', async () => {
      const code = await seedCode();

      const wrong = await exchange(code, { code_verifier: 'w'.repeat(43) });
      expect(wrong.status).toBe(400);
      expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' });
      expect(await db.select().from(oauthTokens)).toEqual([]);

      expect((await exchange(code)).status).toBe(200);
    });

    it.each([
      ['an expired code', { expiresAt: new Date(Date.now() - 1_000) }, {}],
      ['a code issued to another client', { clientId: 'otra-app' }, {}],
      ['a redirect_uri different from the authorization request', {}, { redirect_uri: 'http://localhost:9999/evil' }],
    ] as const)('%s is invalid_grant and issues no token', async (_case, codeOverrides, requestOverrides) => {
      const code = await seedCode(codeOverrides);

      const res = await exchange(code, requestOverrides);

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
      expect(await db.select().from(oauthTokens)).toEqual([]);
    });

    /** "Disconnect" under Connected apps, through the real route, as the code's user. */
    const disconnect = async (): Promise<Response> => {
      const session = await new JwtService({ secret: JWT_SECRET }).signAsync({ sub: userId, email: 'a@example.com' });
      return fetch(`${origin}/api/account/connections/${CLIENT_ID}`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${session}` },
      });
    };

    it('precondition of the next test: disconnecting with a pending code succeeds and removes the consent', async () => {
      await db.insert(oauthGrants).values({ userId, clientId: CLIENT_ID, scopes: [SCOPE_PORTFOLIO_READ] });
      await seedCode();

      expect((await disconnect()).status).toBe(204);
      expect(await db.select().from(oauthGrants)).toEqual([]);
    });

    // Regression: `OAuthGrantsService.revoke` used to keep pending auth codes, so a code issued up to
    // 60 s before the user clicked "disconnect" could still be exchanged for tokens.
    it('a code issued before the user disconnected the app can no longer be exchanged', async () => {
      await db.insert(oauthGrants).values({ userId, clientId: CLIENT_ID, scopes: [SCOPE_PORTFOLIO_READ] });
      const code = await seedCode();
      expect((await disconnect()).status).toBe(204);

      const res = await exchange(code);

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
      expect(await db.select().from(oauthTokens).where(eq(oauthTokens.clientId, CLIENT_ID))).toEqual([]);
    });
  });
});
