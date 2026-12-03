import { applyProgressiveBrackets, type Bracket } from "../fiscal/brackets.js";

/**
 * Test oracle: the IRPF general scale written out as the bracket-by-bracket sum of
 * `IRPF_STATE_SCALE` and `IRPF_DEFAULT_REGIONAL_SCALE` (AEAT 2026). Production code no longer
 * keeps it: with no region, `generalIncomeTax` adds the two scales. The tests use it to pin the
 * combined 19/24/30/37/45/47 rates, the 47% top marginal rate (24.50 + 22.50) and the boundaries.
 */
export const SUMMED_GENERAL_SCALE: readonly Bracket[] = [
  { upTo: 12450, rate: 19 },
  { upTo: 20200, rate: 24 },
  { upTo: 35200, rate: 30 },
  { upTo: 60000, rate: 37 },
  { upTo: 300000, rate: 45 },
  { upTo: null, rate: 47 },
];

/** The former no-region computation: one summed scale, the same minimum and a single floor at zero. */
export function summedScaleTax(base: number, minimum: number): number {
  return Math.max(
    0,
    applyProgressiveBrackets(base, SUMMED_GENERAL_SCALE) - applyProgressiveBrackets(minimum, SUMMED_GENERAL_SCALE),
  );
}
