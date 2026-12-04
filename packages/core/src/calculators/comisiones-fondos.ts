// Fund cost: the same money invested in a high-fee fund and in a low-cost index fund or ETF.
// Pure core; each side delegates to `project`.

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
  /** `feeCost` as a fraction of `lowCostFinal` (0.15 = 15 %); 0 when that value is 0. */
  feeCostShare: number;
  /** Everything the high-fee fund's fees took: `noFeesFinal − highCostFinal`. */
  highCostFees: number;
  /** Everything the low-cost fund's fees took: `noFeesFinal − lowCostFinal`. */
  lowCostFees: number;
  series: FundCostPoint[];
}

export function computeFundCost(_input: FundCostInput): FundCostResult {
  return {
    totalContributed: 0,
    highCostFinal: 0,
    lowCostFinal: 0,
    noFeesFinal: 0,
    feeCost: 0,
    feeCostShare: 0,
    highCostFees: 0,
    lowCostFees: 0,
    series: [],
  };
}
