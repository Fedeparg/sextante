"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { KINSHIP_GROUPS, computeGiftTax, type KinshipGroup } from "@sextante/core/calculators/impuesto-donaciones";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import { useFormat } from "@/shared/format/use-format";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function GiftTaxCalculator() {
  const t = useTranslations("calc.impuesto-donaciones");
  const { formatEUR, formatMultiplier, formatPercent } = useFormat();
  const amount = useBoundNumberField("amount", 100000);
  const reduction = useBoundNumberField("reduction", 0);
  const kinship = useBoundOptionField<KinshipGroup>("kinship", "grupoI_II", KINSHIP_GROUPS);
  const preexistingWealth = useBoundNumberField("preexistingWealth", 0);
  const regionalRebate = useBoundNumberField("regionalRebate", 0);

  const inputs = useInputs({ amount, reduction, kinship, preexistingWealth, regionalRebate });
  const result = useMemo(() => computeGiftTax(inputs), [inputs]);

  return (
    <CalculatorLayout
      layout="sidebar"
      notice={<Notice>{t("note", { year: FISCAL_YEAR_LABEL })}</Notice>}
      inputs={
        <>
          <NumField field={amount} step={5000} />
          <NumField field={reduction} step={1000} />
          <SelectField
            label={t("kinship")}
            value={kinship.value}
            onChange={kinship.set}
            options={[
              { value: "grupoI_II", label: t("kinshipI_II") },
              { value: "grupoIII", label: t("kinshipIII") },
              { value: "grupoIV", label: t("kinshipIV") },
            ]}
            help={t("help.kinship")}
          />
          <NumField field={preexistingWealth} min={0} step={10000} />
          <NumField field={regionalRebate} min={0} max={100} step={5} />
        </>
      }
      results={
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label={t("tax")} value={formatEUR(result.tax)} highlight />
          <Stat label={t("taxableBase")} value={formatEUR(result.taxableBase)} />
          <Stat label={t("grossTax")} value={formatEUR(result.grossTax)} />
          <Stat label={t("coefficient")} value={`× ${formatMultiplier(result.coefficient)}`} />
          <Stat label={t("effectiveRate")} value={formatPercent(result.effectiveRate)} />
        </div>
      }
    />
  );
}
