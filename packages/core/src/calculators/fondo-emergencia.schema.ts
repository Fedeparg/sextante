import { z } from "zod";

import { EMPLOYMENT_TYPES, INCOME_STABILITY, type EmergencyFundInput } from "./fondo-emergencia.js";
import { amount, count } from "./schema-helpers.js";

export const emergencyFundSchema = z.strictObject({
  monthlyExpenses: amount("Essential monthly expenses: housing, food, utilities, insurance, debt payments."),
  employment: z
    .enum(EMPLOYMENT_TYPES)
    .optional()
    .describe("employee (3 months base, default) or self-employed (6 months base)."),
  incomeStability: z
    .enum(INCOME_STABILITY)
    .optional()
    .describe("stable (default) or variable (adds 3 months: commissions, seasonal or irregular income)."),
  dependants: count("People who depend on the household's income; each adds 1 month, up to 3.", 20).optional(),
  currentSavings: amount("What is already set aside for emergencies."),
  monthlySaving: amount("What is added to the fund every month."),
}) satisfies z.ZodType<EmergencyFundInput>;
