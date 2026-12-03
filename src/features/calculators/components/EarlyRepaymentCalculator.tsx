"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computeEarlyRepayment } from "@sextante/core/calculators/amortizacion-anticipada";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function EarlyRepaymentCalculator() {
  const t = useTranslations("calc.amortizacion-anticipada");
  const { formatEUR, formatEURCents, formatNumber } = useFormat();
  const pendingPrincipal = useBoundNumberField("pendingPrincipal", 150000);
  const annualRate = useBoundNumberField("annualRate", 3);
  const remainingYears = useBoundNumberField("remainingYears", 25);
  const extraPayment = useBoundNumberField("extraPayment", 15000);
  const compensationRate = useBoundNumberField("compensationRate", 0);

  const inputs = useInputs({ pendingPrincipal, annualRate, remainingYears, extraPayment, compensationRate });
  const result = useMemo(() => computeEarlyRepayment(inputs), [inputs]);

  const hasFee = result.prepaymentFee > 0;

  return (
    <CalculatorLayout
      layout="sidebar"
      inputs={
        <>
          <NumField field={pendingPrincipal} step={5000} />
          <NumField field={annualRate} step={0.1} max={100} />
          <NumField field={remainingYears} step={1} min={1} max={40} />
          <NumField field={extraPayment} step={1000} />
          <NumField field={compensationRate} step={0.1} max={100} />
        </>
      }
      results={
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label={t("monthlyPaymentBefore")} value={formatEURCents(result.monthlyPaymentBefore)} />
            <Stat label={t("totalInterestBefore")} value={formatEUR(result.totalInterestBefore)} />
            <Stat label={t("prepaymentFee")} value={formatEUR(result.prepaymentFee)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <OptionCard
              title={t("reducePaymentTitle")}
              saved={formatEUR(result.reducePayment.interestSaved)}
              savedLabel={t("interestSaved")}
              detail={t("newPaymentDetail", { payment: formatEURCents(result.reducePayment.newMonthlyPayment) })}
              net={hasFee ? t("netSavedDetail", { amount: formatEUR(result.reducePayment.netSaved) }) : undefined}
            />
            <OptionCard
              title={t("reduceTermTitle")}
              saved={formatEUR(result.reduceTerm.interestSaved)}
              savedLabel={t("interestSaved")}
              detail={t("monthsSavedDetail", { months: formatNumber(result.reduceTerm.monthsSaved) })}
              net={hasFee ? t("netSavedDetail", { amount: formatEUR(result.reduceTerm.netSaved) }) : undefined}
            />
          </div>
        </>
      }
    />
  );
}

function OptionCard({
  title,
  saved,
  savedLabel,
  detail,
  net,
}: {
  title: string;
  saved: string;
  savedLabel: string;
  detail: string;
  net?: string;
}) {
  return (
    <div className="rounded-xl border border-brand bg-brand-soft p-4">
      <div className="text-sm font-semibold text-foreground">{title}</div>
      <div className="mt-2 text-xs text-muted">{savedLabel}</div>
      <div className="text-2xl font-semibold text-brand">{saved}</div>
      <div className="mt-2 text-sm text-foreground">{detail}</div>
      {net && <div className="mt-1 text-sm font-medium text-foreground">{net}</div>}
    </div>
  );
}
