/**
 * Whether `value` is one of the `allowed` literals, narrowing it to their union. A `const` tuple's
 * `includes` only accepts its own literals, so checking an arbitrary string against it needs a
 * widening cast: it lives here once instead of at each call site.
 */
export function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

/**
 * A `const` list that must name EVERY member of the union `T` (and nothing else), for option lists
 * written by hand: adding a member to `T` then fails to compile here instead of silently missing
 * from the UI. Called as `listAll<Kind>()(["a", "b"])`: the first call fixes `T`, the second lets
 * TypeScript infer the literal tuple, which one call cannot do with an explicit type argument.
 */
export function listAll<T extends string>() {
  return <const V extends readonly T[]>(values: V & ([Exclude<T, V[number]>] extends [never] ? unknown : never)): V =>
    values;
}
