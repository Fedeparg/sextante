"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { PAYMENT_MODES, computeCreditCard, type PaymentMode } from "@sextante/core/calculators/tarjeta-credito";
import { useFormat } from "@/shared/format/use-format";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import TimeSeriesChart from "@/shared/charts/TimeSeriesChart";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function CreditCardCalculator() {
  const t = useTranslations("calc.intereses-tarjeta-credito");
  const { formatEUR, formatEURCents, formatNumber } = useFormat();

  const balance = useBoundNumberField("balance", 2000);
  const annualRate = useBoundNumberField("annualRate", 22);
  const paymentMode = useBoundOptionField<PaymentMode>("paymentMode", "fixed", PAYMENT_MODES);
  const monthlyPayment = useBoundNumberField("monthlyPayment", 100);
  const minPercent = useBoundNumberField("minPercent", 3);
  const minFloor = useBoundNumberField("minFloor", 25);

  const inputs = useInputs({ balance, annualRate, paymentMode, monthlyPayment, minPercent, minFloor });
  const result = useMemo(() => computeCreditCard(inputs), [inputs]);

  const isPercent = inputs.paymentMode === "percent";
  const neverPaysOff = result.monthsToPayoff === null;

  return (
    <CalculatorLayout
      layout="sidebar"
      inputs={
        <>
          <NumField field={balance} step={100} />
          <NumField field={annualRate} step={0.5} max={100} />
          <SelectField
            label={t("paymentMode")}
            value={paymentMode.value}
            onChange={paymentMode.set}
            options={[
              { value: "fixed", label: t("modeFixed") },
              { value: "percent", label: t("modePercent") },
            ]}
            help={t("help.paymentMode")}
          />
          {isPercent ? (
            <>
              <NumField field={minPercent} step={0.5} min={0} max={100} />
              <NumField field={minFloor} step={5} min={0} />
            </>
          ) : (
            <NumField field={monthlyPayment} step={10} />
          )}
        </>
      }
      results={
        <>
          {neverPaysOff && (
            <p className="rounded-xl border border-border bg-surface p-4 text-sm text-foreground">{t("never")}</p>
          )}
          <StatGrid>
            <Stat
              label={t("monthsToPayoff")}
              value={neverPaysOff ? "∞" : formatNumber(result.monthsToPayoff ?? 0)}
              highlight
            />
            <Stat label={t("totalInterest")} value={neverPaysOff ? "—" : formatEUR(result.totalInterest)} />
            <Stat label={t("totalPaid")} value={neverPaysOff ? "—" : formatEUR(result.totalPaid)} />
            {isPercent && (
              <Stat label={t("firstPayment")} value={neverPaysOff ? "—" : formatEURCents(result.firstPayment)} />
            )}
          </StatGrid>

          {!neverPaysOff && result.series.length > 1 && (
            <TimeSeriesChart
              title={t("chartTitle")}
              data={result.series}
              xKey="month"
              stack={[]}
              lines={[
                { key: "balance", name: t("seriesBalance"), color: "var(--brand)" },
                { key: "interestPaid", name: t("seriesInterest"), color: "var(--accent)" },
              ]}
              valueKey="balance"
              xLabel={t("axisMonth")}
            />
          )}
        </>
      }
    />
  );
}
