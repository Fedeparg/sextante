/** Loopback hosts whose port may differ from the registered one (RFC 8252 §7.3, as the SDK does). */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Same rule as the MCP SDK's `/authorize` (`redirectUriMatches`): exact match, or the same loopback
 * URI on another port. Any other `redirect_uri` is rejected by the server, so it is never where the
 * code goes.
 */
function matchesRegistered(requested: string, registered: string): boolean {
  if (requested === registered) return true;
  let req: URL;
  let reg: URL;
  try {
    req = new URL(requested);
    reg = new URL(registered);
  } catch {
    return false;
  }
  return (
    LOOPBACK_HOSTS.has(req.hostname) &&
    req.hostname === reg.hostname &&
    req.protocol === reg.protocol &&
    req.pathname === reg.pathname &&
    req.search === reg.search
  );
}

/**
 * Human-checkable label of where a redirect URI sends the user: its host (WHATWG `URL` already
 * returns IDNs in punycode, so a look-alike domain shows as `xn--…`), or the scheme for a native
 * app's custom scheme without a host (`cursor:`).
 */
function destinationLabel(uri: string): string | null {
  try {
    const url = new URL(uri);
    return url.host || url.protocol;
  } catch {
    return null;
  }
}

/**
 * Where the consent screen says the authorization will be sent. The client's name is chosen by
 * whoever registered it (Dynamic Client Registration is open), so the destination host is the only
 * thing on the screen the user can actually check.
 *
 * `authorizeParams` comes from the `/oauth/consent` query, which the sender of the link controls,
 * so its `redirect_uri` is only trusted when it matches one registered by `clientId` (the same rule
 * the server applies). Otherwise every registered destination is listed. Returns unique labels.
 */
export function redirectDestinations(
  authorizeParams: string,
  clientId: string,
  registeredRedirectUris: readonly string[],
): string[] {
  const params = new URLSearchParams(authorizeParams);
  const requested = params.get("redirect_uri");
  const trusted =
    requested !== null && params.get("client_id") === clientId
      ? registeredRedirectUris.filter((registered) => matchesRegistered(requested, registered))
      : [];
  // When the request names a registered URI, show the requested one (its real port included).
  const uris = trusted.length > 0 && requested !== null ? [requested] : registeredRedirectUris;
  return [...new Set(uris.map(destinationLabel).filter((label): label is string => label !== null))];
}
