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
 * Where the consent screen says the authorization may be sent: EVERY redirect URI the client
 * registered, as unique labels. The client's name is chosen by whoever registered it (Dynamic
 * Client Registration is open), so the destinations are what the user can actually check.
 *
 * Deliberately not just the `redirect_uri` of the current request: consent is stored per client
 * (not per redirect URI), so once it is granted, `/authorize` issues codes to ANY registered URI
 * without asking again. Showing only the requested one would let a client register
 * `https://claude.ai/cb` plus `https://evil.example/cb`, get consent while asking for the first,
 * and later receive codes at the second.
 */
export function redirectDestinations(registeredRedirectUris: readonly string[]): string[] {
  return [...new Set(registeredRedirectUris.map(destinationLabel).filter((label): label is string => label !== null))];
}
