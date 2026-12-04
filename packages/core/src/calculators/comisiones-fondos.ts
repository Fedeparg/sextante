// Fund cost: the same money invested in a high-fee fund and in a low-cost index fund or ETF.
// Pure core; each side delegates to `project`.

import { project, type ProjectionInput } from "../projection.js";

export interface FundCostInput {
  /** Lump sum invested on day one. */
  initial: number;
  /** Amount added at the end of every month. */
  monthlyContribution: number;
  /** Expected annual return of the underlying market BEFORE fees, in percent. */
  grossReturn: number;
  years: number;
  /** Total expense ratio (TER) of the high-fee fund, in percent a year. */
  highTer: number;
  /** TER of the low-cost index fund or ETF, in percent a year. */
  lowTer: number;
  /**
   * Annual custody or platform fee charged on the low-cost option only (some brokers charge it on
   * ETFs), in percent. It adds to `lowTer`.
   */
  custodyFee?: number;
}

export interface FundCostPoint {
  year: number;
  contributed: number;
  /** Value in the high-fee fund. */
  highCost: number;
  /** Value in the low-cost fund. */
  lowCost: number;
  /** Value with no fees at all: the market's gross return. */
  noFees: number;
  /** `lowCost − highCost`: what the extra fees have cost so far. */
  gap: number;
}

export interface FundCostResult {
  totalContributed: number;
  highCostFinal: number;
  lowCostFinal: number;
  noFeesFinal: number;
  /** Euros lost by choosing the high-fee fund: `lowCostFinal − highCostFinal`. */
  feeCost: number;
  /** `feeCost` as a percentage of `lowCostFinal` (15 = 15 %); 0 when that value is 0. */
  feeCostShare: number;
  /** Everything the high-fee fund's fees took: `noFeesFinal − highCostFinal`. */
  highCostFees: number;
  /** Everything the low-cost fund's fees took: `noFeesFinal − lowCostFinal`. */
  lowCostFees: number;
  series: FundCostPoint[];
}

export function computeFundCost(input: FundCostInput): FundCostResult {
  const shared: Omit<ProjectionInput, "annualFee"> = {
    initial: input.initial,
    contribution: input.monthlyContribution,
    frequency: "monthly",
    annualRate: input.grossReturn,
    years: input.years,
  };
  const high = project({ ...shared, annualFee: input.highTer });
  const low = project({ ...shared, annualFee: (input.lowTer || 0) + Math.max(0, input.custodyFee || 0) });
  const gross = project({ ...shared, annualFee: 0 });

  // The three projections share inputs and horizon, so their yearly points line up one to one.
  const series = gross.series.map((point, index): FundCostPoint => {
    const highCost = high.series[index]?.value ?? 0;
    const lowCost = low.series[index]?.value ?? 0;
    return {
      year: point.year,
      contributed: point.contributed,
      highCost,
      lowCost,
      noFees: point.value,
      gap: lowCost - highCost,
    };
  });

  const feeCost = low.finalValue - high.finalValue;
  return {
    totalContributed: gross.totalContributed,
    highCostFinal: high.finalValue,
    lowCostFinal: low.finalValue,
    noFeesFinal: gross.finalValue,
    feeCost,
    feeCostShare: low.finalValue > 0 ? (feeCost / low.finalValue) * 100 : 0,
    highCostFees: gross.finalValue - high.finalValue,
    lowCostFees: gross.finalValue - low.finalValue,
    series,
  };
}
