import { z } from "zod";

import {
  DEFAULT_CURRENT_AGE,
  DEFAULT_PART_TIME_UNTIL_AGE,
  DEFAULT_STATE_PENSION_AGE,
  MAX_AGE,
  STATE_PENSION_PAYMENTS,
} from "./fire-plan.js";
import { amount, count, percent } from "./schema-helpers.js";

/** Retirement-plan fields shared by the FIRE and Monte Carlo schemas; all optional and off by default. */
export const retirementPlanShape = {
  currentAge: count(
    `Current age; places the pension and the part-time income in time (default ${DEFAULT_CURRENT_AGE}).`,
    MAX_AGE,
  ).optional(),
  statePensionMonthly: amount(
    `Net state pension per payment, in today's money (${STATE_PENSION_PAYMENTS} payments a year); ` +
      "from the pension age it reduces what is withdrawn from the portfolio.",
  ).optional(),
  statePensionAge: count(
    `Age at which the state pension starts (default ${DEFAULT_STATE_PENSION_AGE}).`,
    MAX_AGE,
  ).optional(),
  partTimeMonthly: amount(
    "Net monthly part-time ('barista') income once retired, in today's money (12 a year); " +
      "until partTimeUntilAge it reduces what is withdrawn from the portfolio.",
  ).optional(),
  partTimeUntilAge: count(
    `Age at which the part-time income ends (default ${DEFAULT_PART_TIME_UNTIL_AGE}).`,
    MAX_AGE,
  ).optional(),
  withdrawalGainShare: percent(
    "If above 0, withdrawals pay the Spanish savings-base IRPF (19-30%) on this % of each " +
      "withdrawal (its capital-gain part) and the portfolio funds spending plus that tax.",
  ).optional(),
};
