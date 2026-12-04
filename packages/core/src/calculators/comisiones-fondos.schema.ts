import { z } from "zod";

import type { FundCostInput } from "./comisiones-fondos.js";
import { amount, horizon, percent } from "./schema-helpers.js";

export const fundCostSchema = z.strictObject({
  initial: amount("Lump sum invested on day one."),
  monthlyContribution: amount("Amount added at the end of every month."),
  grossReturn: percent("Expected annual market return before fees.", -99, 100),
  years: horizon("Horizon in years."),
  highTer: percent("Total expense ratio (TER) of the high-fee fund, e.g. a typical bank fund (1.5-2)."),
  lowTer: percent("TER of the low-cost index fund or ETF (around 0.1-0.4)."),
  custodyFee: percent(
    "Annual custody or platform fee charged on the low-cost option only (some brokers charge it on ETFs); adds to lowTer.",
  ).optional(),
}) satisfies z.ZodType<FundCostInput>;
