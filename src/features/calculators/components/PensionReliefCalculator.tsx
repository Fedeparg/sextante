"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computePensionRelief } from "@sextante/core/calculators/desgravacion-plan-pensiones";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import { SELECTABLE_REGIONS, toSupportedRegion, type RegionSelection } from "@sextante/core/fiscal/regions";
import { useFormat } from "@/shared/format/use-format";
import RegionPrompt from "./RegionPrompt";
import RegionSelectField from "./RegionSelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";

export default function PensionReliefCalculator() {
  const t = useTranslations("calc.desgravacion-plan-pensiones");
  // One money format for the whole result block, as in the other IRPF calculators.
  const { formatEURColumn, formatPercent } = useFormat();
  const grossAnnual = useBoundNumberField("grossAnnual", 40000);
  const contribution = useBoundNumberField("contribution", 1500);
  const employerContribution = useBoundNumberField("employerContribution", 0);
  const region = useBoundOptionField<RegionSelection>("region", "", SELECTABLE_REGIONS);

  const inputs = useInputs({ grossAnnual, contribution, employerContribution, region });
  const result = useMemo(() => computePensionRelief({ ...inputs, region: toSupportedRegion(inputs.region) }), [inputs]);

  return (
    <CalculatorLayout
      layout="sidebar"
      notice={<Notice>{t("note", { year: FISCAL_YEAR_LABEL })}</Notice>}
      inputs={
        <>
          <NumField field={grossAnnual} step={1000} />
          <NumField field={contribution} step={100} />
          <NumField field={employerContribution} min={0} step={500} />
          <RegionSelectField value={region.value} onChange={region.set} />
        </>
      }
      results={
        <>
          <RegionPrompt value={region.value} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t("taxSaving")} value={formatEURColumn(result.taxSaving)} highlight />
            <Stat label={t("appliedContribution")} value={formatEURColumn(result.appliedContribution)} />
            <Stat label={t("netCost")} value={formatEURColumn(result.netCost)} />
            <Stat label={t("savingRate")} value={formatPercent(result.savingRate)} />
            {result.excess > 0 && <Stat label={t("excess")} value={formatEURColumn(result.excess)} />}
            {result.employerApplied > 0 && (
              <Stat label={t("employerApplied")} value={formatEURColumn(result.employerApplied)} />
            )}
            {result.employerApplied > 0 && (
              <Stat label={t("totalApplied")} value={formatEURColumn(result.totalApplied)} />
            )}
          </div>
        </>
      }
    />
  );
}
