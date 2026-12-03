"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeFire } from "@sextante/core/calculators/fire";
import { FREQUENCIES, type Frequency } from "@sextante/core/projection";
import { Link } from "@/i18n/navigation";
import { useFormat } from "@/shared/format/use-format";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import BreakdownDonut from "@/shared/charts/BreakdownDonut";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function FireCalculator() {
  const t = useTranslations("calc.independencia-financiera");
  const { formatEUR } = useFormat();
  const tf = useTranslations("frequency");
  const tc = useTranslations("chart");

  const annualExpenses = useBoundNumberField("annualExpenses", 24000);
  const currentSavings = useBoundNumberField("currentSavings", 20000);
  const savings = useBoundNumberField("savings", 800);
  const frequency = useBoundOptionField<Frequency>("frequency", "monthly", FREQUENCIES);
  const annualReturn = useBoundNumberField("annualReturn", 5);
  const withdrawalRate = useBoundNumberField("withdrawalRate", 4);
  const savingsGrowth = useBoundNumberField("savingsGrowth", 0);

  const inputs = useInputs({
    annualExpenses,
    currentSavings,
    savings,
    frequency,
    annualReturn,
    withdrawalRate,
    savingsGrowth,
  });
  const result = useMemo(() => computeFire(inputs), [inputs]);

  const yearsLabel =
    result.yearsToFire === null
      ? t("notReached")
      : result.yearsToFire === 0
        ? t("alreadyFree")
        : t("years", { years: result.yearsToFire });

  const firePoint = result.series.find((p) => p.year === result.yearsToFire) ?? result.series.at(-1);

  const frequencyOptions = FREQUENCIES.map((f) => ({ value: f, label: tf(f) }));

  return (
    <CalculatorLayout
      layout="grid"
      inputs={
        <>
          <NumField field={annualExpenses} step={1000} />
          <NumField field={currentSavings} step={1000} />
          <NumField field={savings} step={50} />
          <SelectField
            label={tf("label")}
            value={frequency.value}
            options={frequencyOptions}
            onChange={frequency.set}
            help={tf("help")}
          />
          <NumField field={annualReturn} step={0.5} max={100} />
          <NumField field={withdrawalRate} step={0.1} min={1} max={100} />
          <NumField field={savingsGrowth} step={0.5} max={100} />
        </>
      }
      results={
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("fireNumber")} value={formatEUR(result.fireNumber)} highlight />
            <Stat label={t("yearsToFire")} value={yearsLabel} />
          </div>

          <TimeSeriesChart
            title={t("chartTitle")}
            data={result.series}
            xKey="year"
            stack={[
              { key: "contributed", name: tc("contributed"), color: "var(--brand)" },
              { key: "interest", name: tc("interest"), color: "var(--accent)" },
            ]}
            lines={[{ key: "target", name: t("seriesTarget"), color: "var(--muted)" }]}
            valueKey="value"
            contributedKey="contributed"
            interestKey="interest"
          />

          {firePoint && (
            <BreakdownDonut
              title={t("donutTitle")}
              centerLabel={t("donutCenter")}
              data={[
                { name: tc("contributed"), value: firePoint.contributed, color: "var(--brand)" },
                { name: tc("interest"), value: firePoint.interest, color: "var(--accent)" },
              ]}
            />
          )}

          <p className="text-sm text-muted">
            <Link
              href="/calculadoras/simulador-montecarlo"
              className="font-medium text-brand underline underline-offset-2"
            >
              {t("monteCarloLink")}
            </Link>
          </p>
        </>
      }
    />
  );
}
