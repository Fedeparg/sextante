"use client";

import { useDeferredValue, useMemo } from "react";
import { useTranslations } from "next-intl";
import { firstItem, lastItem } from "@sextante/core/arrays";
import {
  classicTargetSuccessRate,
  MAX_RETIREMENT_YEARS,
  MAX_VOLATILITY,
  SENSITIVITY_RATES,
  simulateFire,
  withdrawalSensitivity,
  type ReturnModel,
} from "@sextante/core/calculators/fire-montecarlo";
import { HISTORICAL_RETURNS } from "@sextante/core/data/shiller-returns";
import { useFormat } from "@/shared/format/use-format";
import NumberField from "@/shared/ui/NumberField";
import Notice from "@/shared/ui/Notice";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import {
  GuardrailFields,
  RetirementPlanFields,
  useGuardrailFields,
  useRetirementPlanFields,
} from "./RetirementPlanFields";
import { useInputs } from "./use-inputs";

const MODELS = ["lognormal", "historical"] as const;
type ModelKind = (typeof MODELS)[number];

/** A rate as the table prints it (`formatPercent` shows up to two decimals). */
const shownRate = (rate: number) => Math.round(rate * 100) / 100;

/**
 * Whether the chosen rate gets its own table row. A rate of 0 or below is not a withdrawal rate
 * (the FIRE number falls back to 4 %), so it would label a row "0 %" with another rate's figures.
 */
const hasOwnRow = (chosen: number) => Number.isFinite(chosen) && chosen > 0;

/**
 * The presets the table simulates: all of them except the one that prints like the chosen rate,
 * whose row is the headline itself. `?withdrawalRate=4.001` then shows one "4 %" row, not two.
 */
function presetsBesides(chosen: number): readonly number[] {
  if (!hasOwnRow(chosen)) return SENSITIVITY_RATES;
  return SENSITIVITY_RATES.filter((rate) => shownRate(rate) !== shownRate(chosen));
}

const FIRST_YEAR = firstItem(HISTORICAL_RETURNS).year;
const LAST_YEAR = lastItem(HISTORICAL_RETURNS).year;

export default function MonteCarloCalculator() {
  const t = useTranslations("calc.simulador-montecarlo");
  const { formatCurrency, formatPercent } = useFormat();

  // Same keys as the FIRE calculator wherever the value means the same.
  const annualExpenses = useBoundNumberField("annualExpenses", 24000);
  const currentSavings = useBoundNumberField("currentSavings", 20000);
  const monthlySavings = useBoundNumberField("savings", 800);
  const annualReturn = useBoundNumberField("annualReturn", 5);
  const volatility = useBoundNumberField("volatility", 15);
  const withdrawalRate = useBoundNumberField("withdrawalRate", 4);
  const retirementYears = useBoundNumberField("retirementYears", 40);
  const model = useBoundOptionField<ModelKind>("model", "lognormal", MODELS);
  const stockShare = useBoundNumberField("stockShare", 60);

  // The headline (5,000 paths × ~120 years) takes about 50 ms on an M1 Pro and the table about
  // 30 ms more (several times that on a modest phone), and both recompute on every keystroke. `useDeferredValue` tells React the simulation may lag
  // "behind": the field updates instantly and the result is recomputed at low priority,
  // discarding intermediate computations while typing continues. A single object is deferred
  // so all values change together. The seed is fixed, so the result is identical on server
  // and client.
  const fields = useInputs({
    annualExpenses,
    currentSavings,
    monthlySavings,
    annualReturn,
    volatility,
    withdrawalRate,
    retirementYears,
    model,
    stockShare,
  });
  const retirement = useRetirementPlanFields();
  const spending = useGuardrailFields();
  const { plan } = retirement;
  const { guardrail } = spending;
  const latestInputs = useMemo(() => {
    const { model: modelKind, stockShare: share, ...rest } = fields;
    return {
      ...rest,
      ...plan,
      ...guardrail,
      returnModel: (modelKind === "historical"
        ? { kind: "historical", stockShare: share }
        : { kind: "lognormal" }) satisfies ReturnModel,
    };
  }, [fields, plan, guardrail]);
  const inputs = useDeferredValue(latestInputs);
  // While the deferred value lags behind the latest keystroke, what is shown belongs to the
  // previous input: it is flagged and dimmed so nobody reads a stale result as the new one.
  const recalculating = inputs !== latestInputs;
  const result = useMemo(() => simulateFire(inputs), [inputs]);
  // Same input at the preset withdrawal rates, with the same lives as the headline (same seed and
  // path count). The chosen rate's row is the headline result itself: same figure by construction
  // and one simulation fewer.
  const sensitivity = useMemo(() => {
    const presets = withdrawalSensitivity(inputs, presetsBesides(inputs.withdrawalRate));
    if (!hasOwnRow(inputs.withdrawalRate)) return presets;
    const chosen = { rate: inputs.withdrawalRate, fireNumber: result.fireNumber, successRate: result.successRate };
    return [...presets, chosen].sort((a, b) => a.rate - b.rate);
  }, [inputs, result]);
  // Only with a plan: the success of waiting for the classic target, on the headline's lives.
  const planActive = retirement.active;
  const classicSuccess = useMemo(() => (planActive ? classicTargetSuccessRate(inputs) : null), [inputs, planActive]);

  const { p10, p50, p90 } = result.yearsToFire;
  const medianLabel = p50 === null ? t("notReached") : p50 === 0 ? t("alreadyFree") : t("years", { years: p50 });
  const rangeLabel = p10 === null ? null : p90 === null ? t("rangeOpen", { p10 }) : t("range", { p10, p90 });
  const deterministicLabel =
    result.deterministicYearsToFire === null
      ? t("deterministicNotReached")
      : t("deterministic", { years: result.deterministicYearsToFire });

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice>{t("note")}</Notice>}
      inputs={
        <>
          <NumField field={annualExpenses} min={0} step={1000} />
          <NumField field={currentSavings} min={0} step={1000} />
          <NumberField
            label={t("monthlySavings")}
            value={monthlySavings.value}
            onChange={monthlySavings.set}
            min={0}
            step={50}
            help={t("help.monthlySavings")}
          />
          <SelectField
            label={t("model")}
            value={model.value}
            onChange={model.set}
            options={MODELS.map((m) => ({ value: m, label: t(`models.${m}`) }))}
            help={t("help.model", { from: FIRST_YEAR, to: LAST_YEAR })}
          />
          {/* Each model shows only its own parameters; the other's are kept in the URL. */}
          {fields.model === "historical" ? (
            <NumField field={stockShare} step={5} min={0} max={100} />
          ) : (
            <>
              <NumField field={annualReturn} step={0.5} max={100} />
              <NumField field={volatility} step={1} min={0} max={MAX_VOLATILITY} />
            </>
          )}
          <NumField field={withdrawalRate} step={0.1} min={1} max={100} />
          <NumField field={retirementYears} step={1} min={0} max={MAX_RETIREMENT_YEARS} />
          <RetirementPlanFields fields={retirement.fields} />
          <GuardrailFields fields={spending.fields} />
        </>
      }
      results={
        <div className={`grid gap-6 transition-opacity ${recalculating ? "opacity-60" : ""}`} aria-busy={recalculating}>
          <p role="status" className="sr-only">
            {recalculating ? t("recalculating") : ""}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("successRate")} value={formatPercent(result.successRate * 100)} highlight />
            <Stat label={t("medianYears")} value={medianLabel} />
            <Stat label={t("reachRate")} value={formatPercent(result.reachRate * 100)} />
            <Stat label={t("survivalRate")} value={formatPercent(result.survivalRate * 100)} />
            {classicSuccess !== null && (
              <Stat label={t("classicSuccess")} value={formatPercent(classicSuccess * 100)} />
            )}
          </div>
          {classicSuccess !== null && <p className="text-sm text-muted">{t("planNote")}</p>}

          <p className="text-sm text-muted">
            {rangeLabel && <>{rangeLabel} </>}
            {deterministicLabel}
          </p>

          <TimeSeriesChart
            title={t("chartTitle")}
            data={result.series}
            xKey="year"
            stack={[]}
            bands={[
              { lowKey: "p10", highKey: "p90", name: t("band80"), color: "var(--brand)" },
              { lowKey: "p25", highKey: "p75", name: t("band50"), color: "var(--brand)" },
            ]}
            lines={[
              { key: "p50", name: t("seriesMedian"), color: "var(--brand)", dashed: false },
              { key: "deterministic", name: t("seriesDeterministic"), color: "var(--accent)" },
              { key: "target", name: t("seriesTarget"), color: "var(--muted)" },
            ]}
            valueKey="p50"
            selectable={false}
            showTotal={false}
          />

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[24rem] text-left text-sm">
              <caption className="px-3 pt-3 text-left text-xs text-muted">{t("sensitivityCaption")}</caption>
              <thead>
                <tr className="border-b border-border text-muted">
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("sensitivityRate")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {t("sensitivityTarget")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {t("successRate")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sensitivity.map((row) => (
                  <tr
                    key={row.rate}
                    className={`border-b border-border last:border-0 ${row.rate === fields.withdrawalRate ? "bg-surface-2" : ""}`}
                  >
                    <th scope="row" className="px-3 py-2 font-normal text-foreground">
                      {formatPercent(row.rate)}
                    </th>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">
                      {formatCurrency(row.fireNumber, "EUR")}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">
                      {formatPercent(row.successRate * 100)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {fields.model === "historical" && (
            <p className="text-xs text-muted">{t("historicalSource", { from: FIRST_YEAR, to: LAST_YEAR })}</p>
          )}
        </div>
      }
    />
  );
}
