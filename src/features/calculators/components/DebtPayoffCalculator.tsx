"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  computeDebtPayoff,
  type Debt,
  type PayoffStrategy,
  type StrategyResult,
} from "@sextante/core/calculators/plan-pago-deudas";
import { useFormat } from "@/shared/format/use-format";
import NumberField from "@/shared/ui/NumberField";
import Notice from "@/shared/ui/Notice";
import Stat from "@/shared/ui/Stat";
import StatGrid from "@/shared/ui/StatGrid";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import CalculatorLayout, { type FieldGroup } from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, type FieldBinding } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

type DebtSlot = { balance: FieldBinding<number>; annualRate: FieldBinding<number>; minPayment: FieldBinding<number> };

/**
 * One debt's three fields. The debts are a fixed set of slots rather than a list the user grows:
 * fixed fields are what `CalculatorState` can put in the URL and in saved scenarios, and a slot
 * with a 0 balance is simply ignored by the computation.
 */
function useDebtSlot(n: number, defaults: Debt): DebtSlot {
  const balance = useBoundNumberField(`debt${n}Balance`, defaults.balance);
  const annualRate = useBoundNumberField(`debt${n}Rate`, defaults.annualRate);
  const minPayment = useBoundNumberField(`debt${n}Min`, defaults.minPayment);
  return useMemo(() => ({ balance, annualRate, minPayment }), [balance, annualRate, minPayment]);
}

const EMPTY_DEBT: Debt = { balance: 0, annualRate: 0, minPayment: 0 };

export default function DebtPayoffCalculator() {
  const t = useTranslations("calc.plan-pago-deudas");
  const { formatEUR, formatNumber } = useFormat();

  // Defaults: a revolving card, a car loan and a personal loan; the fourth slot starts empty.
  const slots = [
    useDebtSlot(1, { balance: 3000, annualRate: 22, minPayment: 90 }),
    useDebtSlot(2, { balance: 8000, annualRate: 7, minPayment: 160 }),
    useDebtSlot(3, { balance: 2000, annualRate: 12, minPayment: 60 }),
    useDebtSlot(4, EMPTY_DEBT),
  ] as const;
  const monthlyBudget = useBoundNumberField("monthlyBudget", 600);

  const [s1, s2, s3, s4] = slots;
  const inputs = useInputs({
    d1b: s1.balance,
    d1r: s1.annualRate,
    d1m: s1.minPayment,
    d2b: s2.balance,
    d2r: s2.annualRate,
    d2m: s2.minPayment,
    d3b: s3.balance,
    d3r: s3.annualRate,
    d3m: s3.minPayment,
    d4b: s4.balance,
    d4r: s4.annualRate,
    d4m: s4.minPayment,
    monthlyBudget,
  });
  const result = useMemo(
    () =>
      computeDebtPayoff({
        // Every slot goes in, empty ones too, so a debt's index in the result is its slot number − 1.
        debts: [
          { balance: inputs.d1b, annualRate: inputs.d1r, minPayment: inputs.d1m },
          { balance: inputs.d2b, annualRate: inputs.d2r, minPayment: inputs.d2m },
          { balance: inputs.d3b, annualRate: inputs.d3r, minPayment: inputs.d3m },
          { balance: inputs.d4b, annualRate: inputs.d4r, minPayment: inputs.d4m },
        ],
        monthlyBudget: inputs.monthlyBudget,
      }),
    [inputs],
  );

  const groups: FieldGroup[] = [
    {
      id: "budget",
      title: t("groupBudget"),
      fields: <NumField field={monthlyBudget} step={50} min={0} />,
    },
    ...slots.map((slot, i) => {
      const n = i + 1;
      return {
        id: `debt${n}`,
        title: t("groupDebt", { n }),
        columns: 3 as const,
        fields: (
          <>
            <NumberField
              label={t("balance", { n })}
              value={slot.balance.value}
              onChange={slot.balance.set}
              step={100}
              min={0}
              help={t("help.balance")}
            />
            <NumberField
              label={t("annualRate", { n })}
              value={slot.annualRate.value}
              onChange={slot.annualRate.set}
              step={0.5}
              min={0}
              max={100}
              help={t("help.annualRate")}
            />
            <NumberField
              label={t("minPayment", { n })}
              value={slot.minPayment.value}
              onChange={slot.minPayment.set}
              step={10}
              min={0}
              help={t("help.minPayment")}
            />
          </>
        ),
      };
    }),
  ];

  const bothFinish = result.avalanche.monthsToDebtFree !== null && result.snowball.monthsToDebtFree !== null;

  // A render helper, not a nested component: a component defined in here would remount on every render.
  function renderStrategy(strategy: PayoffStrategy, outcome: StrategyResult) {
    return (
      <section className="grid gap-3" aria-labelledby={`strategy-${strategy}`}>
        <h3 id={`strategy-${strategy}`} className="text-sm font-semibold text-foreground">
          {t(`strategy.${strategy}`)}
        </h3>
        <StatGrid columns={3}>
          <Stat
            label={t("monthsToDebtFree")}
            value={outcome.monthsToDebtFree === null ? "—" : formatNumber(outcome.monthsToDebtFree)}
          />
          <Stat
            label={t("totalInterest")}
            value={outcome.totalInterest === null ? "—" : formatEUR(outcome.totalInterest)}
          />
          <Stat label={t("totalPaid")} value={outcome.totalPaid === null ? "—" : formatEUR(outcome.totalPaid)} />
        </StatGrid>
        {outcome.payoffOrder.length > 0 && (
          <div className="grid gap-1 text-sm">
            <span className="text-muted">{t("payoffOrder")}</span>
            <ol className="grid list-inside list-decimal gap-1 text-foreground">
              {outcome.payoffOrder.map((event) => (
                <li key={event.debt}>{t("payoffItem", { n: event.debt + 1, month: event.month })}</li>
              ))}
            </ol>
          </div>
        )}
      </section>
    );
  }

  return (
    <CalculatorLayout
      layout="grouped"
      groups={groups}
      results={
        <>
          {!result.feasible ? (
            <Notice>
              {t("infeasible", {
                minimums: formatEUR(result.minimumsTotal),
                shortfall: formatEUR(result.shortfall),
              })}
            </Notice>
          ) : (
            !bothFinish && <Notice>{t("never")}</Notice>
          )}

          {result.feasible && (
            <>
              <StatGrid columns={3}>
                <Stat
                  label={t("interestSaved")}
                  value={result.interestSaved === null ? "—" : formatEUR(result.interestSaved)}
                  highlight
                />
                <Stat label={t("totalDebt")} value={formatEUR(result.totalDebt)} />
                <Stat label={t("minimumsTotal")} value={formatEUR(result.minimumsTotal)} />
              </StatGrid>
              {renderStrategy("avalanche", result.avalanche)}
              {renderStrategy("snowball", result.snowball)}
            </>
          )}

          {result.series.length > 1 && (
            <TimeSeriesChart
              title={t("chartTitle")}
              data={result.series}
              xKey="month"
              stack={[]}
              lines={[
                { key: "avalanche", name: t("strategy.avalanche"), color: "var(--brand)", dashed: false },
                { key: "snowball", name: t("strategy.snowball"), color: "var(--accent)" },
              ]}
              valueKey="avalanche"
              xLabel={t("axisMonth")}
            />
          )}
        </>
      }
    />
  );
}
