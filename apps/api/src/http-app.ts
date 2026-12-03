import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

import { sameOriginGuard } from './common/same-origin.middleware.js';
import type { Env } from './config/env.js';
import { mountMcp } from './mcp/mount-mcp.js';

/**
 * Paths under `/api` that accept cross-site requests by design (see `sameOriginGuard`):
 *  - `/mcp`: Bearer-only, called by remote MCP clients; it never reads the session cookie.
 *  - `/notifications/unsubscribe`: RFC 8058 one-click unsubscribe, which mail clients POST from
 *    anywhere. It is authorised by the signed token in the URL, not by the cookie.
 */
const CROSS_SITE_PATHS = ['/mcp', '/notifications/unsubscribe'] as const;

export type HttpAppOptions = Omit<NestApplicationOptions, 'bodyParser'> & {
  /** Mounts the OAuth Authorization Server and the MCP endpoint (production always does). */
  mcp?: boolean;
};

/**
 * Creates the HTTP application with the production middleware stack. `main.ts` and the tests that
 * boot the whole app share it, so the tests exercise the same hardening that ships.
 *
 * Order matters (Express runs middleware in registration order, and Nest registers its controller
 * routes later, on `listen()`):
 *  1. `cookieParser`, which the OAuth `/authorize` needs.
 *  2. The OAuth/MCP routes, which parse their own bodies (`/token` is form-encoded by spec).
 *  3. The same-origin check for every state-changing `/api` request, BEFORE any body parsing:
 *     a cross-site request is rejected without reading its body.
 *  4. A JSON-only body parser for the Nest controllers. Nest's default would also parse
 *     `application/x-www-form-urlencoded`, which an HTML form on another site can send without a
 *     CORS preflight; JSON cannot be sent that way, so every endpoint with a body schema now
 *     rejects a form post with a 400.
 */
export async function createHttpApp(
  module: Parameters<typeof NestFactory.create>[0],
  options: HttpAppOptions = {},
): Promise<NestExpressApplication> {
  const { mcp = false, ...nestOptions } = options;
  const app = await NestFactory.create<NestExpressApplication>(module, { ...nestOptions, bodyParser: false });
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.use(cookieParser());
  // /api fits the same-origin topology (the TLS proxy in prod, Next rewrites in dev).
  app.setGlobalPrefix('api');
  if (mcp) mountMcp(app);

  app.use(
    '/api',
    sameOriginGuard({
      allowedOrigin: new URL(config.get('APP_URL', { infer: true })).origin,
      exemptPaths: CROSS_SITE_PATHS,
    }),
  );
  app.useBodyParser('json');
  return app;
}
