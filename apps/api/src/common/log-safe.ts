/** Longest user-supplied value written to a log line; tickers and ISINs are far shorter. */
const MAX_LOGGED_LENGTH = 64;

/**
 * A user-supplied value made safe to interpolate into a log line: control characters (`\n`, `\r`,
 * ANSI escapes) and invisible format characters (bidi overrides) become `?`, so a ticker such as
 * `"AAPL\n[Nest] … LOG fake entry"` cannot forge extra log entries or hide text, and overly long
 * values are cut.
 */
export function logSafe(value: string): string {
  const printable = value.replace(/[\p{Cc}\p{Cf}]/gu, '?');
  return printable.length > MAX_LOGGED_LENGTH ? `${printable.slice(0, MAX_LOGGED_LENGTH)}…` : printable;
}
