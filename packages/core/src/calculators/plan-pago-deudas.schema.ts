import { z } from "zod";

import type { DebtPayoffInput } from "./plan-pago-deudas.js";
import { amount, percent } from "./schema-helpers.js";

/** Enough for any household; the cap bounds the month-by-month simulation's work. */
const MAX_DEBTS = 10;

export const debtPayoffSchema = z.strictObject({
  debts: z
    .array(
      z.strictObject({
        balance: amount("Outstanding balance today. A debt at 0 is ignored."),
        annualRate: percent(
          "Nominal annual interest rate (TIN), charged monthly at annualRate / 12. Not the TAE, which is higher because it includes monthly compounding and fees.",
        ),
        minPayment: amount("Minimum monthly payment the lender requires."),
      }),
    )
    .min(1)
    .max(MAX_DEBTS)
    .describe(`The debts to pay off (1 to ${MAX_DEBTS}); results refer to them by their position (0-based).`),
  monthlyBudget: amount(
    "Total paid towards all the debts every month. Must cover the minimum payments; the rest goes to the target debt.",
  ),
}) satisfies z.ZodType<DebtPayoffInput>;
