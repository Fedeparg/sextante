import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Methods that never change state: a cross-site GET is a navigation, not a forged mutation. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * `Sec-Fetch-Site` values a browser sends for requests our own pages make (`same-origin`) or that
 * the user started directly, e.g. by typing the URL (`none`). `same-site` is rejected on purpose: a
 * sibling subdomain of the production host is a different application and must not be able to
 * drive this one with the user's cookie.
 */
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

export type SameOriginOptions = {
  /** The public origin of the app (`new URL(APP_URL).origin`). */
  allowedOrigin: string;
  /**
   * Paths (relative to where the middleware is mounted) that accept cross-site requests by design,
   * e.g. a Bearer-only endpoint or the RFC 8058 one-click unsubscribe.
   */
  exemptPaths?: readonly string[];
};

/**
 * Rejects state-changing requests that a browser sent from another site (CSRF, login CSRF).
 *
 * The session cookie is `SameSite=Lax`, which already stops cross-SITE form posts, but not posts
 * from a sibling subdomain (same site), nor a top-level navigation that sets a cookie. This check
 * closes both with the request metadata browsers attach and pages cannot forge:
 *  1. `Sec-Fetch-Site` (all current browsers over HTTPS and on localhost): must be `same-origin`
 *     or `none`.
 *  2. Otherwise `Origin` (older browsers, or a plain-http LAN origin where browsers omit
 *     `Sec-Fetch-*`): must equal the app's public origin. `Origin: null` is rejected.
 *  3. With neither header the request did not come from a browser (curl, the Next server-side
 *     fetches, mail providers): there is no ambient browser cookie to abuse, so it passes.
 */
export function sameOriginGuard({ allowedOrigin, exemptPaths = [] }: SameOriginOptions): RequestHandler {
  const exempt = new Set(exemptPaths);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method) || exempt.has(req.path)) {
      next();
      return;
    }

    const fetchSite = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    const allowed =
      typeof fetchSite === 'string'
        ? ALLOWED_FETCH_SITES.has(fetchSite)
        : origin === undefined || origin === allowedOrigin;

    if (allowed) {
      next();
      return;
    }
    // Same shape as Nest's own `ForbiddenException` body, so the frontend handles it like any 403.
    res.status(403).json({ statusCode: 403, error: 'Forbidden', message: 'Cross-site request rejected' });
  };
}
