import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Keeps `/authorize` errors on our origin instead of redirecting them to the client.
 *
 * The MCP SDK's handler sends every error found after it has resolved the client (a missing
 * `response_type`, a bad `scope` or `resource`…) as a 302 to the client's registered
 * `redirect_uri` with `?error=…`. Registration is open (DCR), so anyone can register
 * `https://phish.example/` and hand out `https://<our host>/authorize?client_id=…` as a link that
 * bounces through our trusted domain with no login and no consent: an open redirect
 * (RFC 9700 §4.11.2). The SDK has no hook for this, and its parameter validation runs before our
 * provider is called, so the redirect is intercepted here: ANY off-origin redirect that carries
 * `error` becomes a 400 with the same JSON body the SDK uses for its own pre-redirect errors. The
 * presence of `code` is deliberately not an exemption: the SDK keeps the registered URI's own
 * query, so a client registered as `https://phish.example/?code=1` would otherwise slip through.
 * The provider's success redirect never carries `error`, because `registerClient` refuses
 * redirect URIs whose query already has `code`, `error` or `state`.
 *
 * Trade-off: a legitimate client that sends a malformed request also gets the 400 page instead of
 * an error callback. That only happens on a client bug, and RFC 9700 allows it. The user's own
 * "Deny" on the consent screen is unaffected: that redirect is made by the page, not here.
 *
 * Must be mounted on `/authorize` BEFORE the SDK router.
 */
export function keepAuthorizeErrorsOnOrigin(issuer: URL): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const redirect = res.redirect.bind(res) as (status: number, url: string) => void;

    // Express 5 accepts `redirect(url)` and `redirect(status, url)`.
    const guarded = (statusOrUrl: number | string, maybeUrl?: string): void => {
      const status = typeof statusOrUrl === 'number' ? statusOrUrl : 302;
      const url = typeof statusOrUrl === 'string' ? statusOrUrl : (maybeUrl ?? '');
      const target = parseUrl(url, issuer);
      if (target && target.origin !== issuer.origin && target.searchParams.has('error')) {
        res.status(400).json({
          error: target.searchParams.get('error'),
          error_description: target.searchParams.get('error_description') ?? undefined,
        });
        return;
      }
      redirect(status, url);
    };
    res.redirect = guarded;
    next();
  };
}

function parseUrl(url: string, base: URL): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}
