"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { SPAIN_SAVINGS_WITHHOLDING_PCT } from "@sextante/core/fiscal/countries";
import { computeDeposit } from "@sextante/core/calculators/deposito";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import BreakdownDonut from "@/shared/charts/BreakdownDonut";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

type Props = {
  /** i18n namespace ("deposito-plazo-fijo" | "cuenta-remunerada"). */
  namespace: string;
  /** Key of the first field: "principal" (deposit) or "balance" (account). */
  principalKey: "principal" | "balance";
  /** Default initial principal/balance. */
  defaultPrincipal: number;
  /** Default APR ("TAE"; the deposit and the account usually differ). */
  defaultApr: number;
};

/**
 * UI engine shared by the fixed-term deposit and the interest-bearing account: same
 * computation (`computeDeposit`) and same structure; only the labels (namespace), the first
 * field's key and the defaults change. This avoids duplicating the layout across two almost
 * identical calculators.
 */
export default function DepositLikeCalculator({ namespace, principalKey, defaultPrincipal, defaultApr }: Props) {
  const t = useTranslations(`calc.${namespace}`);
  const { formatEUR } = useFormat();
  // The URL key is the field's own ("principal" or "balance"), not a fixed name: that way the
  // shared link describes what each calculator really is.
  const principal = useBoundNumberField(principalKey, defaultPrincipal);
  const apr = useBoundNumberField("apr", defaultApr);
  const years = useBoundNumberField("years", 1);
  const withholdingRate = useBoundNumberField("withholdingRate", SPAIN_SAVINGS_WITHHOLDING_PCT);
  const inflationRate = useBoundNumberField("inflationRate", 2.5);

  const inputs = useInputs({ principal, apr, years, withholdingRate, inflationRate });
  const result = useMemo(() => computeDeposit(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="sidebar"
      inputs={
        <>
          <NumField field={principal} step={1000} />
          <NumField field={apr} step={0.1} max={100} />
          <NumField field={years} step={0.5} />
          <NumField field={withholdingRate} step={1} max={100} />
          <NumField field={inflationRate} step={0.5} max={100} />
        </>
      }
      results={
        <>
          <StatGrid>
            <Stat label={t("finalNet")} value={formatEUR(result.finalNet)} highlight />
            <Stat label={t("realFinalNet")} value={formatEUR(result.realFinalNet)} />
            <Stat label={t("netInterest")} value={formatEUR(result.netInterest)} />
            <Stat label={t("withheld")} value={formatEUR(result.withheld)} />
          </StatGrid>

          <BreakdownDonut
            title={t("donutTitle")}
            centerLabel={t("donutCenter")}
            data={[
              { name: t("sliceCapital"), value: inputs.principal, color: "var(--brand)" },
              { name: t("sliceNet"), value: result.netInterest, color: "var(--accent)" },
              { name: t("sliceTax"), value: result.withheld, color: "var(--muted)" },
            ]}
          />
        </>
      }
    />
  );
}
