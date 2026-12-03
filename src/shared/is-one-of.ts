/**
 * Whether `value` is one of the `allowed` literals, narrowing it to their union. A `const` tuple's
 * `includes` only accepts its own literals, so checking an arbitrary string against it needs a
 * widening cast: it lives here once instead of at each call site.
 */
export function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}
