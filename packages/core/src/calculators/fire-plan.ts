export interface RetirementPlanInput {
  currentAge?: number;
  statePensionMonthly?: number;
  statePensionAge?: number;
  partTimeMonthly?: number;
  partTimeUntilAge?: number;
  withdrawalGainShare?: number;
}

export const DEFAULT_CURRENT_AGE = 35;
export const STATE_PENSION_PAYMENTS = 12;

export interface RetirementPlan {
  withdrawalAt: (year: number) => number;
  steadyYear: number;
}

export function retirementPlan(spending: number, input: RetirementPlanInput): RetirementPlan {
  void input;
  return { withdrawalAt: () => spending, steadyYear: 1 };
}

export function retirementTargets(plan: RetirementPlan, withdrawalRatePct: number, lastYear: number): Float64Array {
  return new Float64Array(lastYear + 1).fill(plan.withdrawalAt(1) / (withdrawalRatePct / 100));
}
