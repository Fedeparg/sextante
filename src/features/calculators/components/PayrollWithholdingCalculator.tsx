"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computePayrollWithholding } from "@sextante/core/calculators/irpf-nomina";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import { CONTRACT_TYPES, PAYMENT_COUNTS, type ContractType, type PaymentCount } from "@sextante/core/fiscal/irpf";
import { SELECTABLE_REGIONS, toSupportedRegion, type RegionSelection } from "@sextante/core/fiscal/regions";
import { useFormat } from "@/shared/format/use-format";
import RegionPrompt from "./RegionPrompt";
import RegionSelectField from "./RegionSelectField";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { PersonalCircumstancesFields, usePersonalCircumstances } from "./PersonalCircumstances";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function PayrollWithholdingCalculator() {
  const t = useTranslations("calc.irpf-nomina");
  // One money format for the whole result block (see `formatEURColumn`).
  const { formatEURColumn, formatPercent } = useFormat();
  // Payslip details
  const grossAnnual = useBoundNumberField("grossAnnual", 30000);
  const payments = useBoundOptionField<PaymentCount>("payments", "14", PAYMENT_COUNTS);
  const contractType = useBoundOptionField<ContractType>("contractType", "indefinido", CONTRACT_TYPES);
  const region = useBoundOptionField<RegionSelection>("region", "", SELECTABLE_REGIONS);
  const pensionContribution = useBoundNumberField("pensionContribution", 0);
  // Personal and family situation
  const personal = usePersonalCircumstances();

  const inputs = useInputs({
    grossAnnual,
    payments,
    contractType,
    region,
    pensionContribution,
    ...personal,
  });
  const result = useMemo(
    () =>
      computePayrollWithholding({
        ...inputs,
        payments: inputs.payments === "12" ? 12 : 14,
        region: toSupportedRegion(inputs.region),
        jointReturn: inputs.jointReturn === "yes",
      }),
    [inputs],
  );

  return (
    <CalculatorLayout
      layout="grid"
      notice={<Notice>{t("note", { year: FISCAL_YEAR_LABEL })}</Notice>}
      inputs={
        <>
          <NumField field={grossAnnual} step={1000} />
          <SelectField
            label={t("payments")}
            value={payments.value}
            onChange={payments.set}
            options={[
              { value: "14", label: t("payments14") },
              { value: "12", label: t("payments12") },
            ]}
            help={t("help.payments")}
          />
          <SelectField
            label={t("contractType")}
            value={contractType.value}
            onChange={contractType.set}
            options={[
              { value: "indefinido", label: t("contractIndefinido") },
              { value: "temporal", label: t("contractTemporal") },
            ]}
            help={t("help.contractType")}
          />
          <NumField field={pensionContribution} step={100} />
          <RegionSelectField value={region.value} onChange={region.set} />
          <PersonalCircumstancesFields fields={personal} />
        </>
      }
      results={
        <>
          <RegionPrompt value={region.value} />
          <StatGrid columns={3}>
            <Stat label={t("withholdingRate")} value={formatPercent(result.withholdingRate)} highlight />
            <Stat label={t("withholdingPerPayment")} value={formatEURColumn(result.withholdingPerPayment)} />
            <Stat label={t("netPerPayment")} value={formatEURColumn(result.netPerPayment)} />
            <Stat label={t("annualWithholding")} value={formatEURColumn(result.annualWithholding)} />
            <Stat label={t("socialSecurityPerPayment")} value={formatEURColumn(result.socialSecurityPerPayment)} />
            <Stat label={t("grossPerPayment")} value={formatEURColumn(result.grossPerPayment)} />
          </StatGrid>
        </>
      }
    />
  );
}
