import { createHash } from 'node:crypto';

import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { firstItem, itemAt } from '@sextante/core/arrays';
import { SESSION_COOKIE } from '@sextante/core/contracts';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import type { Database } from '../db/database.module.js';
import {
  incomeEvents,
  loginTokens,
  mcpAuditLog,
  oauthAuthCodes,
  oauthGrants,
  oauthTokens,
  portfolioSnapshots,
  positionLots,
  positions,
  savedScenarios,
  savingsPendingBalances,
  userNotificationSettings,
  users,
} from '../db/schema.js';
import { DevEmailService } from '../email/dev-email.service.js';
import { createHttpApp } from '../http-app.js';
import { createTestDb, insertUser, resetDb } from '../../test/db.js';
import { disableStartupBackfill, waitForStartupJobs } from '../../test/startup-jobs.js';
import { SESSION_TTL_SECONDS } from './session.constants.js';
import { testDatabaseUrl } from '../../test/worker-db.js';

/**
 * `AppModule` is imported lazily: `ConfigModule.forRoot({ validate })` validates the environment when
 * the module is evaluated, and these tests set theirs in `beforeAll`, i.e. after the imports.
 */
const loadAppModule = async () => (await import('../app.module.js')).AppModule;

const SECRET = 'test-secret-for-the-auth-controller';
const APP_URL = 'https://sextante.example.test';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Boots the full app (same setup as `main.ts`, without MCP) on a free port. */
async function bootApp(): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const app = await createHttpApp(await loadAppModule(), { abortOnError: false, logger: false });
  // As in production: the first proxy is trusted, so `X-Forwarded-For` sets the client IP.
  // The tests rely on it so they do not share the `/auth/request` throttling quota.
  app.set('trust proxy', 1);
  await app.listen(0, '127.0.0.1');
  return { app, baseUrl: `${await app.getUrl()}/api/auth` };
}

let nextClientIp = 1;

/** POSTs JSON from a "fresh" client IP (or the given one), via `X-Forwarded-For`. */
function postJson(url: string, body: unknown, clientIp = `10.0.0.${nextClientIp++}`): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': clientIp },
    body: JSON.stringify(body),
  });
}

/** `Set-Cookie` header of the session cookie (or undefined if the response does not touch it). */
function sessionSetCookie(res: Response): string | undefined {
  return res.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
}

/** Session cookie value from a `Set-Cookie` header. */
function cookieValue(setCookie: string): string {
  return itemAt(setCookie.split(';'), 0).slice(SESSION_COOKIE.length + 1);
}

describe('AuthController (HTTP)', () => {
  const original = { ...process.env };
  let app: NestExpressApplication;
  let baseUrl: string;
  let db: Database;
  let closeDb: () => Promise<void>;
  /** "Sent" magic links: the dev transport is stubbed to capture them. */
  let sentLinks: { to: string; link: string; locale: string }[];

  /** Plain token of the last link sent (the one that would reach the user's inbox). */
  const lastToken = (): string => {
    const link = sentLinks.at(-1)?.link;
    if (!link) throw new Error('No link was sent');
    return new URL(link).searchParams.get('token') ?? '';
  };

  /**
   * Changes `COOKIE_SECURE` with the app already running. The validated config is frozen when
   * `AppModule` is imported, so touching `process.env` no longer has any effect: the read is intercepted.
   */
  const stubCookieSecure = (secure: boolean): void => {
    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const realGet = config.get.bind(config) as unknown as (key: string, ...rest: unknown[]) => unknown;
    vi.spyOn(config, 'get').mockImplementation(((key: string, ...rest: unknown[]) =>
      key === 'COOKIE_SECURE' ? secure : realGet(key, ...rest)) as typeof config.get);
  };

  /** Requests a link through the real route and returns its plain token. */
  const requestToken = async (email: string): Promise<string> => {
    const res = await postJson(`${baseUrl}/request`, { email });
    expect(res.status).toBe(202);
    return lastToken();
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl();
    process.env.JWT_SECRET = SECRET;
    process.env.EMAIL_TRANSPORT = 'dev';
    process.env.EMAIL_FROM = 'Sextante <no-reply@example.test>';
    process.env.APP_URL = APP_URL;
    // The crons must not deadlock with the TRUNCATE in `resetDb` (see imports.controller.test).
    process.env.PRICE_REFRESH_CRON = '0 0 4 1 1 *';
    process.env.PRICE_INTRADAY_CRON = 'off';
    delete process.env.COOKIE_SECURE;

    ({ db, close: closeDb } = createTestDb());
    disableStartupBackfill();
    ({ app, baseUrl } = await bootApp());
    await waitForStartupJobs(app);
  });

  beforeEach(async () => {
    await resetDb(db);
    sentLinks = [];
    vi.spyOn(DevEmailService.prototype, 'sendMagicLink').mockImplementation((to, link, locale) => {
      sentLinks.push({ to, link, locale });
      return Promise.resolve();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
    await resetDb(db);
    await closeDb();
    process.env = original;
  });

  describe('POST /auth/request', () => {
    it('responds 202 with the same body whether or not the email exists (no user enumeration)', async () => {
      await insertUser(db, 'existing@example.com');

      const known = await postJson(`${baseUrl}/request`, { email: 'existing@example.com' });
      const unknown = await postJson(`${baseUrl}/request`, { email: 'new@example.com' });

      expect(known.status).toBe(202);
      expect(unknown.status).toBe(202);
      expect(await known.json()).toEqual({ ok: true });
      expect(await unknown.json()).toEqual({ ok: true });
      // Both get a link: the response does not distinguish a new account from an existing one.
      expect(sentLinks.map((s) => s.to)).toEqual(['existing@example.com', 'new@example.com']);
    });

    it('limits links per email even when the IP changes: the 4th within 15 min is 202 but not sent', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        // Each request from a different IP: the per-IP limit does not apply, the per-email one does.
        statuses.push((await postJson(`${baseUrl}/request`, { email: 'victim@example.com' })).status);
      }

      expect(statuses).toEqual([202, 202, 202, 202]);
      expect(sentLinks).toHaveLength(3);
      expect(await db.select().from(loginTokens)).toHaveLength(3);
      // Another address does not share the quota.
      await postJson(`${baseUrl}/request`, { email: 'other@example.com' });
      expect(sentLinks).toHaveLength(4);
    });

    it('does not create the user when the link is requested: it is created on verification', async () => {
      await postJson(`${baseUrl}/request`, { email: 'new@example.com' });

      expect(await db.select().from(users)).toHaveLength(0);
    });

    it('stores only the token hash, with a 15-minute expiry', async () => {
      const before = Date.now();
      const token = await requestToken('a@example.com');

      const row = firstItem(await db.select().from(loginTokens));
      expect(row.tokenHash).toBe(sha256(token));
      expect(row.tokenHash).not.toContain(token);
      expect(row.consumedAt).toBeNull();
      const ttl = row.expiresAt.getTime() - before;
      expect(ttl).toBeGreaterThan(14 * 60_000);
      expect(ttl).toBeLessThanOrEqual(15 * 60_000 + 5_000);
      // The link points to the public frontend.
      expect(itemAt(sentLinks, 0).link.startsWith(`${APP_URL}/auth/verify?token=`)).toBe(true);
    });

    it('lower-cases the email before storing and sending it', async () => {
      await postJson(`${baseUrl}/request`, { email: 'A@Example.COM' });

      expect(itemAt(sentLinks, 0).to).toBe('a@example.com');
      const row = firstItem(await db.select().from(loginTokens));
      expect(row.email).toBe('a@example.com');
    });

    it('sends the link in the requested language (Spanish by default), pointing to that locale', async () => {
      await postJson(`${baseUrl}/request`, { email: 'a@example.com' });
      await postJson(`${baseUrl}/request`, { email: 'b@example.com', locale: 'en' });

      expect(sentLinks.map((sent) => sent.locale)).toEqual(['es', 'en']);
      expect(itemAt(sentLinks, 0).link.startsWith(`${APP_URL}/auth/verify?token=`)).toBe(true);
      expect(itemAt(sentLinks, 1).link.startsWith(`${APP_URL}/en/auth/verify?token=`)).toBe(true);
    });

    it('rejects an unsupported language with 400', async () => {
      const res = await postJson(`${baseUrl}/request`, { email: 'a@example.com', locale: 'fr' });

      expect(res.status).toBe(400);
      expect(sentLinks).toHaveLength(0);
    });

    it('rejects an invalid email with 400 and sends nothing', async () => {
      const res = await postJson(`${baseUrl}/request`, { email: 'not-an-email' });

      expect(res.status).toBe(400);
      expect(sentLinks).toHaveLength(0);
    });

    it('generates a different token on every request', async () => {
      const first = await requestToken('a@example.com');
      const second = await requestToken('a@example.com');

      expect(second).not.toBe(first);
    });
  });

  describe('POST /auth/verify', () => {
    it('creates the user on first login and opens a session with a cookie', async () => {
      const token = await requestToken('New@Example.com');

      const res = await postJson(`${baseUrl}/verify`, { token });

      expect(res.status).toBe(200);
      const user = firstItem(await db.select().from(users));
      expect(user.email).toBe('new@example.com');
      expect(await res.json()).toEqual({ id: user.id, email: 'new@example.com' });
      expect(sessionSetCookie(res)).toBeDefined();
    });

    it('reuses the existing user on later logins (no duplicate)', async () => {
      const id = await insertUser(db, 'a@example.com');
      const token = await requestToken('a@example.com');

      const res = await postJson(`${baseUrl}/verify`, { token });

      expect(((await res.json()) as { id: string }).id).toBe(id);
      expect(await db.select().from(users)).toHaveLength(1);
    });

    it('the token is single-use: reusing it returns 401 and opens no session', async () => {
      const token = await requestToken('a@example.com');
      expect((await postJson(`${baseUrl}/verify`, { token })).status).toBe(200);

      const again = await postJson(`${baseUrl}/verify`, { token });

      expect(again.status).toBe(401);
      expect(sessionSetCookie(again)).toBeUndefined();
    });

    it('two concurrent redemptions of the same token: only one wins', async () => {
      const token = await requestToken('a@example.com');

      const results = await Promise.all([
        postJson(`${baseUrl}/verify`, { token }),
        postJson(`${baseUrl}/verify`, { token }),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('an expired token returns 401 and does not create the user', async () => {
      const token = await requestToken('a@example.com');
      await db
        .update(loginTokens)
        .set({ expiresAt: new Date(Date.now() - 1_000) })
        .where(eq(loginTokens.tokenHash, sha256(token)));

      const res = await postJson(`${baseUrl}/verify`, { token });

      expect(res.status).toBe(401);
      expect(await db.select().from(users)).toHaveLength(0);
    });

    it('an unknown (well-formed) token returns 401', async () => {
      const res = await postJson(`${baseUrl}/verify`, { token: 'x'.repeat(43) });

      expect(res.status).toBe(401);
    });

    it('a malformed token (too short or missing) returns 400', async () => {
      expect((await postJson(`${baseUrl}/verify`, { token: 'short' })).status).toBe(400);
      expect((await postJson(`${baseUrl}/verify`, {})).status).toBe(400);
    });

    it('the created user is the one of the redeemed link, not of another pending link', async () => {
      const tokenA = await requestToken('a@example.com');
      await requestToken('b@example.com');

      const res = await postJson(`${baseUrl}/verify`, { token: tokenA });

      expect(((await res.json()) as { email: string }).email).toBe('a@example.com');
    });
  });

  describe('POST /auth/link (preview without redeeming)', () => {
    it("returns the link's email and does not consume the token", async () => {
      const token = await requestToken('A@Example.com');

      const res = await postJson(`${baseUrl}/link`, { token });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ email: 'a@example.com' });
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await db.select().from(users)).toHaveLength(0);
      expect((await postJson(`${baseUrl}/verify`, { token })).status).toBe(200);
    });

    it('answers the same 401 for a consumed, an expired and an unknown token', async () => {
      const consumed = await requestToken('a@example.com');
      await postJson(`${baseUrl}/verify`, { token: consumed });
      const expired = await requestToken('b@example.com');
      await db
        .update(loginTokens)
        .set({ expiresAt: new Date(Date.now() - 1_000) })
        .where(eq(loginTokens.tokenHash, sha256(expired)));

      const bodies = await Promise.all(
        [consumed, expired, 'x'.repeat(43)].map(async (token) => {
          const res = await postJson(`${baseUrl}/link`, { token });
          return { status: res.status, body: await res.json() };
        }),
      );

      expect(bodies.map((b) => b.status)).toEqual([401, 401, 401]);
      expect(new Set(bodies.map((b) => JSON.stringify(b.body))).size).toBe(1);
    });

    it('rejects a malformed token with 400', async () => {
      expect((await postJson(`${baseUrl}/link`, { token: 'short' })).status).toBe(400);
    });
  });

  describe('session cookie and JWT', () => {
    it('the cookie is HttpOnly, SameSite=Lax, path / and lasts 7 days', async () => {
      const token = await requestToken('a@example.com');

      const setCookie = sessionSetCookie(await postJson(`${baseUrl}/verify`, { token }));

      expect(setCookie).toBeDefined();
      expect(setCookie).toMatch(/;\s*HttpOnly/i);
      expect(setCookie).toMatch(/;\s*SameSite=Lax/i);
      expect(setCookie).toMatch(/;\s*Path=\//i);
      expect(setCookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    });

    it('is not Secure by default (allows serving a frontend on http://localhost)', async () => {
      const token = await requestToken('a@example.com');

      const setCookie = sessionSetCookie(await postJson(`${baseUrl}/verify`, { token }));

      expect(setCookie).not.toMatch(/;\s*Secure/i);
    });

    it('is Secure when COOKIE_SECURE=true', async () => {
      stubCookieSecure(true);
      const token = await requestToken('a@example.com');

      const setCookie = sessionSetCookie(await postJson(`${baseUrl}/verify`, { token }));

      expect(setCookie).toMatch(/;\s*Secure/i);
    });

    it('is not Secure with COOKIE_SECURE=false', async () => {
      stubCookieSecure(false);
      const token = await requestToken('a@example.com');

      const setCookie = sessionSetCookie(await postJson(`${baseUrl}/verify`, { token }));

      expect(setCookie).not.toMatch(/;\s*Secure/i);
    });

    it('the JWT carries sub and email, is signed with JWT_SECRET and expires after 7 days', async () => {
      const token = await requestToken('a@example.com');
      const res = await postJson(`${baseUrl}/verify`, { token });
      const user = (await res.json()) as { id: string; email: string };
      const jwt = cookieValue(sessionSetCookie(res) ?? '');

      const payload = await new JwtService({ secret: SECRET }).verifyAsync<{
        sub: string;
        email: string;
        iat: number;
        exp: number;
      }>(jwt);

      expect(payload.sub).toBe(user.id);
      expect(payload.email).toBe('a@example.com');
      // The user's session version at signing time (0 for a newly created user).
      expect(payload).toHaveProperty('ver', 0);
      expect(payload.exp - payload.iat).toBe(SESSION_TTL_SECONDS);
      await expect(new JwtService({ secret: 'other-secret' }).verifyAsync(jwt)).rejects.toThrow();
    });
  });

  describe('GET /auth/me', () => {
    it('returns the user with a session obtained through the real flow', async () => {
      const token = await requestToken('a@example.com');
      const login = await postJson(`${baseUrl}/verify`, { token });
      const user = (await login.json()) as { id: string; email: string };
      const jwt = cookieValue(sessionSetCookie(login) ?? '');

      const res = await fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(user);
    });

    it('returns 401 without a cookie', async () => {
      expect((await fetch(`${baseUrl}/me`)).status).toBe(401);
    });

    it('returns 401 with a JWT signed with another secret', async () => {
      const id = await insertUser(db, 'a@example.com');
      const forged = await new JwtService({ secret: 'other-secret' }).signAsync({ sub: id, email: 'a@example.com' });

      const res = await fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${forged}` } });

      expect(res.status).toBe(401);
    });

    it('returns 401 with a JWT signed with the right secret but another HMAC algorithm (HS256 is pinned)', async () => {
      const id = await insertUser(db, 'a@example.com');
      const hs512 = await new JwtService({ secret: SECRET }).signAsync(
        { sub: id, email: 'a@example.com', ver: 0 },
        { algorithm: 'HS512' },
      );
      const hs256 = await new JwtService({ secret: SECRET }).signAsync({ sub: id, email: 'a@example.com', ver: 0 });

      const me = (jwt: string) => fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });

      expect((await me(hs512)).status).toBe(401);
      expect((await me(hs256)).status).toBe(200);
    });

    it('returns 401 with an expired JWT', async () => {
      const id = await insertUser(db, 'a@example.com');
      const expired = await new JwtService({ secret: SECRET }).signAsync(
        { sub: id, email: 'a@example.com' },
        { expiresIn: -10 },
      );

      const res = await fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${expired}` } });

      expect(res.status).toBe(401);
    });

    it('returns 401 with a tampered JWT', async () => {
      const id = await insertUser(db, 'a@example.com');
      const valid = await new JwtService({ secret: SECRET }).signAsync({ sub: id, email: 'a@example.com' });
      const tampered = `${valid.slice(0, -4)}AAAA`;

      const res = await fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${tampered}` } });

      expect(res.status).toBe(401);
    });
  });

  describe('GET /auth/account/export', () => {
    // The logic lives in `account/`, but the route is a public contract (the frontend consumes it).
    it('requires a session', async () => {
      expect((await fetch(`${baseUrl}/account/export`)).status).toBe(401);
    });

    it('downloads the user data as a JSON attachment', async () => {
      const id = await insertUser(db, 'a@example.com');
      const jwt = await new JwtService({ secret: SECRET }).signAsync({ sub: id, email: 'a@example.com' });

      const res = await fetch(`${baseUrl}/account/export`, { headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="sextante-datos.json"');
      expect(await res.json()).toMatchObject({
        email: 'a@example.com',
        positions: [],
        positionLots: [],
        portfolioHistory: [],
        savedScenarios: [],
        connectedApps: [],
        notificationSettings: { fireAlertsEnabled: false },
      });
    });
  });

  describe('POST /auth/logout', () => {
    it('clears the session cookie (expired and empty, with the same attributes)', async () => {
      const res = await postJson(`${baseUrl}/logout`, {});

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      const setCookie = sessionSetCookie(res);
      expect(setCookie).toBeDefined();
      expect(cookieValue(setCookie ?? '')).toBe('');
      expect(setCookie).toMatch(/Expires=Thu, 01 Jan 1970/i);
      expect(setCookie).toMatch(/;\s*HttpOnly/i);
      expect(setCookie).toMatch(/;\s*Path=\//i);
    });
  });

  describe('session revocation', () => {
    /** Logs in through the real flow and returns the cookie's JWT. */
    const login = async (email: string): Promise<string> => {
      const token = await requestToken(email);
      const res = await postJson(`${baseUrl}/verify`, { token });
      return cookieValue(sessionSetCookie(res) ?? '');
    };
    const me = (jwt: string): Promise<Response> =>
      fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });
    const postWithSession = (path: string, jwt: string): Promise<Response> =>
      fetch(`${baseUrl}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE}=${jwt}` },
        body: '{}',
      });

    it('after logout, the previous JWT stops working even though it has not expired', async () => {
      const jwt = await login('a@example.com');
      expect((await me(jwt)).status).toBe(200);

      expect((await postWithSession('logout', jwt)).status).toBe(200);

      expect((await me(jwt)).status).toBe(401);
    });

    it('logout also invalidates the other sessions of the same user, not those of other users', async () => {
      const laptop = await login('a@example.com');
      const phone = await login('a@example.com');
      const other = await login('b@example.com');

      await postWithSession('logout', laptop);

      expect((await me(phone)).status).toBe(401);
      expect((await me(other)).status).toBe(200);
    });

    it('a new login after logout works', async () => {
      await postWithSession('logout', await login('a@example.com'));

      expect((await me(await login('a@example.com'))).status).toBe(200);
    });

    it('POST /auth/sessions/revoke closes every session and clears the cookie', async () => {
      const laptop = await login('a@example.com');
      const phone = await login('a@example.com');

      const res = await postWithSession('sessions/revoke', laptop);

      expect(res.status).toBe(200);
      expect(cookieValue(sessionSetCookie(res) ?? 'x')).toBe('');
      expect((await me(laptop)).status).toBe(401);
      expect((await me(phone)).status).toBe(401);
    });

    it('POST /auth/sessions/revoke also disconnects every connected app, and only those of the user', async () => {
      const jwt = await login('a@example.com');
      const a = firstItem(await db.select({ id: users.id }).from(users)).id;
      const b = await insertUser(db, 'b@example.com');
      for (const userId of [a, b]) {
        await db.insert(oauthGrants).values({ userId, clientId: 'claude', scopes: ['portfolio:read'] });
        await db.insert(oauthTokens).values({
          tokenHash: sha256(`${userId}-refresh`),
          type: 'refresh',
          userId,
          clientId: 'claude',
          scopes: ['portfolio:read'],
          audience: `${APP_URL}/api/mcp`,
          expiresAt: new Date(Date.now() + 3_600_000),
        });
        await db.insert(oauthAuthCodes).values({
          codeHash: sha256(`${userId}-code`),
          userId,
          clientId: 'claude',
          scopes: ['portfolio:read'],
          codeChallenge: 'challenge',
          redirectUri: 'https://claude.ai/callback',
          expiresAt: new Date(Date.now() + 60_000),
        });
      }

      expect((await postWithSession('sessions/revoke', jwt)).status).toBe(200);

      for (const table of [oauthGrants, oauthTokens, oauthAuthCodes]) {
        expect(await db.select({ userId: table.userId }).from(table)).toEqual([{ userId: b }]);
      }
    });

    it('a plain logout keeps the connected apps (signing out of one browser must not disconnect them)', async () => {
      const jwt = await login('a@example.com');
      const userId = firstItem(await db.select({ id: users.id }).from(users)).id;
      await db.insert(oauthGrants).values({ userId, clientId: 'claude', scopes: ['portfolio:read'] });

      await postWithSession('logout', jwt);

      expect(await db.select().from(oauthGrants)).toHaveLength(1);
    });

    it('POST /auth/sessions/revoke requires a session', async () => {
      expect((await postJson(`${baseUrl}/sessions/revoke`, {})).status).toBe(401);
    });

    it('a JWT issued before session versions existed (no `ver`) stays valid until logout', async () => {
      const id = await insertUser(db, 'a@example.com');
      const legacy = await new JwtService({ secret: SECRET }).signAsync({ sub: id, email: 'a@example.com' });

      expect((await me(legacy)).status).toBe(200);
      await postWithSession('logout', legacy);
      expect((await me(legacy)).status).toBe(401);
    });

    it('deleting the account invalidates its sessions', async () => {
      const jwt = await login('a@example.com');

      const res = await fetch(`${baseUrl}/account`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${jwt}` },
      });

      expect(res.status).toBe(204);
      expect((await me(jwt)).status).toBe(401);
    });
  });

  describe('DELETE /auth/account (GDPR erasure)', () => {
    /** Seeds one row in EVERY table that references a user, for `owner`. */
    const seedEverything = async (owner: string): Promise<void> => {
      const position = firstItem(
        await db
          .insert(positions)
          .values({ userId: owner, ticker: 'IWDA', quantity: '1', avgPrice: '100' })
          .returning({ id: positions.id }),
      );
      await db.insert(positionLots).values({
        userId: owner,
        positionId: position.id,
        kind: 'buy',
        quantity: '1',
        price: '100',
        tradedAt: '2026-01-02',
      });
      await db
        .insert(incomeEvents)
        .values({ userId: owner, kind: 'dividend', paidAt: '2025-08-06', gross: '1', source: 'manual' });
      await db.insert(savingsPendingBalances).values({ userId: owner, originYear: 2024, kind: 'gains', amount: '-10' });
      await db.insert(portfolioSnapshots).values({
        userId: owner,
        date: '2026-01-02',
        invested: '100',
        marketValue: '100',
        valuedPositions: 1,
        totalPositions: 1,
        fxRates: { USD: 1, EUR: 1.1 },
      });
      await db.insert(savedScenarios).values({ userId: owner, slug: 'fire', name: 'Plan', inputs: {} });
      await db.insert(oauthGrants).values({ userId: owner, clientId: 'c1', scopes: ['portfolio:read'] });
      await db.insert(oauthAuthCodes).values({
        codeHash: `${owner}-code`,
        userId: owner,
        clientId: 'c1',
        scopes: ['portfolio:read'],
        codeChallenge: 'x',
        redirectUri: 'http://localhost:9999/callback',
        expiresAt: new Date(Date.now() + 60_000),
      });
      await db.insert(oauthTokens).values({
        tokenHash: `${owner}-token`,
        type: 'access',
        userId: owner,
        clientId: 'c1',
        scopes: ['portfolio:read'],
        audience: `${APP_URL}/api/mcp`,
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      await db.insert(mcpAuditLog).values({ userId: owner, clientId: 'c1', tool: 'list_positions', outcome: 'ok' });
      await db.insert(userNotificationSettings).values({ userId: owner, fireAlertsEnabled: true });
    };

    /** Rows owned by `owner` in every table with a `user_id` column, read from the catalog. */
    const rowsPerTable = async (owner: string): Promise<Record<string, number>> => {
      const tables = await db.execute<{ table_name: string }>(
        sql`select table_name from information_schema.columns
            where table_schema = 'public' and column_name = 'user_id' order by table_name`,
      );
      const counts: Record<string, number> = {};
      for (const { table_name: table } of tables) {
        const [row] = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier(table)} where user_id = ${owner}`,
        );
        counts[table] = row?.n ?? 0;
      }
      return counts;
    };

    it('erases the user rows in every table with a user_id column and leaves another user untouched', async () => {
      const idA = await insertUser(db, 'a@example.com');
      const idB = await insertUser(db, 'b@example.com');
      await seedEverything(idA);
      await seedEverything(idB);
      const before = await rowsPerTable(idA);
      // Guard against a vacuous sweep: a new user-owned table must be seeded above, or this fails.
      expect(Object.entries(before).filter(([, n]) => n === 0)).toEqual([]);
      const beforeB = await rowsPerTable(idB);
      const jwt = await new JwtService({ secret: SECRET }).signAsync({ sub: idA, email: 'a@example.com' });

      const res = await fetch(`${baseUrl}/account`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${jwt}` },
      });

      expect(res.status).toBe(204);
      expect(Object.values(await rowsPerTable(idA)).every((n) => n === 0)).toBe(true);
      expect(await db.select().from(users).where(eq(users.id, idA))).toEqual([]);
      expect(await rowsPerTable(idB)).toEqual(beforeB);
    });

    // Regression: `login_tokens` is keyed by email, not `user_id`, so the sweep above cannot see it;
    // account deletion used to leave the email there until the 30-day reaper.
    it('also erases the magic-link rows that hold the user email', async () => {
      const token = await requestToken('a@example.com');
      const jwt = cookieValue(sessionSetCookie(await postJson(`${baseUrl}/verify`, { token })) ?? '');

      await fetch(`${baseUrl}/account`, { method: 'DELETE', headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });

      expect(await db.select().from(loginTokens).where(eq(loginTokens.email, 'a@example.com'))).toEqual([]);
    });

    it('logging in again with the same email after deletion starts an empty account', async () => {
      const idA = await insertUser(db, 'a@example.com');
      await seedEverything(idA);
      const jwt = await new JwtService({ secret: SECRET }).signAsync({ sub: idA, email: 'a@example.com' });
      await fetch(`${baseUrl}/account`, { method: 'DELETE', headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });

      const token = await requestToken('a@example.com');
      expect((await postJson(`${baseUrl}/verify`, { token })).status).toBe(200);

      const [fresh] = await db.select().from(users).where(eq(users.email, 'a@example.com'));
      expect(fresh?.id).toBeDefined();
      expect(fresh?.id).not.toBe(idA);
      expect(Object.values(await rowsPerTable(fresh?.id ?? '')).every((n) => n === 0)).toBe(true);
    });

    it("removes the user's pending and used login links, and only theirs (GDPR erasure)", async () => {
      const token = await requestToken('a@example.com');
      const jwt = cookieValue(sessionSetCookie(await postJson(`${baseUrl}/verify`, { token })) ?? '');
      await requestToken('a@example.com');
      await requestToken('b@example.com');

      const res = await fetch(`${baseUrl}/account`, {
        method: 'DELETE',
        headers: { Cookie: `${SESSION_COOKIE}=${jwt}` },
      });

      expect(res.status).toBe(204);
      const remaining = await db.select({ email: loginTokens.email }).from(loginTokens);
      expect(remaining).toEqual([{ email: 'b@example.com' }]);
    });
  });

  describe('cross-site requests (CSRF)', () => {
    const verifyWith = (token: string, headers: Record<string, string>): Promise<Response> =>
      fetch(`${baseUrl}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ token }),
      });

    it('rejects a form-encoded verify (what a cross-site <form> can send) and leaves the token usable', async () => {
      const token = await requestToken('victim@example.com');

      const form = await fetch(`${baseUrl}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
      });

      expect(form.status).toBe(400);
      expect(sessionSetCookie(form)).toBeUndefined();
      expect((await postJson(`${baseUrl}/verify`, { token })).status).toBe(200);
    });

    it.each(['cross-site', 'same-site'])(
      'rejects a verify with Sec-Fetch-Site: %s (403), without consuming the token',
      async (site) => {
        const token = await requestToken('victim@example.com');

        const res = await verifyWith(token, { 'Sec-Fetch-Site': site, Origin: APP_URL });

        expect(res.status).toBe(403);
        expect(sessionSetCookie(res)).toBeUndefined();
        expect((await postJson(`${baseUrl}/verify`, { token })).status).toBe(200);
      },
    );

    it('rejects a cross-site request before parsing its body (403, not a JSON parse error)', async () => {
      const res = await fetch(`${baseUrl}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
        body: '{not json',
      });

      expect(res.status).toBe(403);
    });

    it('accepts Sec-Fetch-Site: same-origin', async () => {
      const token = await requestToken('a@example.com');

      expect((await verifyWith(token, { 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
    });

    it('without Sec-Fetch-Site, requires the Origin to be the app origin', async () => {
      const token = await requestToken('a@example.com');

      expect((await verifyWith(token, { Origin: 'https://evil.example' })).status).toBe(403);
      expect((await verifyWith(token, { Origin: APP_URL })).status).toBe(200);
    });

    it('protects cookie-authenticated mutations: a cross-site "sign out everywhere" does nothing', async () => {
      const jwt = cookieValue(
        sessionSetCookie(await postJson(`${baseUrl}/verify`, { token: await requestToken('a@example.com') })) ?? '',
      );

      const res = await fetch(`${baseUrl}/sessions/revoke`, {
        method: 'POST',
        headers: { Cookie: `${SESSION_COOKIE}=${jwt}`, 'Sec-Fetch-Site': 'cross-site' },
      });

      expect(res.status).toBe(403);
      const me = await fetch(`${baseUrl}/me`, { headers: { Cookie: `${SESSION_COOKIE}=${jwt}` } });
      expect(me.status).toBe(200);
    });

    it('keeps the RFC 8058 one-click unsubscribe reachable cross-site (token-authorised, no cookie)', async () => {
      const res = await fetch(`${baseUrl.replace(/\/auth$/, '')}/notifications/unsubscribe?token=bogus`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'cross-site' },
        body: 'List-Unsubscribe=One-Click',
      });

      expect(res.status).toBe(204);
    });
  });

  describe('/auth/request throttling', () => {
    it('allows 5 requests per minute from the same IP and rejects the sixth with 429', async () => {
      const ip = '192.0.2.50';
      for (let i = 0; i < 5; i += 1) {
        expect((await postJson(`${baseUrl}/request`, { email: 'a@example.com' }, ip)).status).toBe(202);
      }

      const sixth = await postJson(`${baseUrl}/request`, { email: 'a@example.com' }, ip);

      expect(sixth.status).toBe(429);
      // Another IP does not share the quota.
      expect((await postJson(`${baseUrl}/request`, { email: 'a@example.com' }, '192.0.2.51')).status).toBe(202);
    });
  });
});
