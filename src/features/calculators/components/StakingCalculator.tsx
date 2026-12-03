"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { SPAIN_SAVINGS_WITHHOLDING_PCT } from "@sextante/core/fiscal/countries";
import { computeStaking } from "@sextante/core/calculators/staking";
import { useFormat } from "@/shared/format/use-format";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField } from "./CalculatorState";
import NumField from "./NumField";
import GrowthCharts from "./GrowthCharts";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function StakingCalculator() {
  const t = useTranslations("calc.staking");
  const { formatEUR } = useFormat();

  const principal = useBoundNumberField("principal", 5000);
  const apy = useBoundNumberField("apy", 8);
  const years = useBoundNumberField("years", 5);
  const withholdingRate = useBoundNumberField("withholdingRate", SPAIN_SAVINGS_WITHHOLDING_PCT);

  const inputs = useInputs({ principal, apy, years, withholdingRate });
  const result = useMemo(() => computeStaking(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="sidebar"
      notice={<Notice>{t("note")}</Notice>}
      inputs={
        <>
          <NumField field={principal} step={500} />
          <NumField field={apy} step={0.5} max={1000} />
          <NumField field={years} step={1} max={50} />
          <NumField field={withholdingRate} step={1} max={100} />
        </>
      }
      results={
        <>
          <StatGrid>
            <Stat label={t("netFinalValue")} value={formatEUR(result.netFinalValue)} highlight />
            <Stat label={t("finalValue")} value={formatEUR(result.finalValue)} />
            <Stat label={t("rewards")} value={formatEUR(result.rewards)} />
            <Stat label={t("netRewards")} value={formatEUR(result.netRewards)} />
          </StatGrid>

          <GrowthCharts
            series={result.series}
            totals={{ contributed: inputs.principal, interest: result.rewards }}
            names={{ contributed: t("seriesPrincipal"), interest: t("seriesRewards") }}
          />
        </>
      }
    />
  );
}
