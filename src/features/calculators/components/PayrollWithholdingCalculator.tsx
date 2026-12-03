"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { computePayrollWithholding } from "@sextante/core/calculators/irpf-nomina";
import { FISCAL_YEAR_LABEL } from "@sextante/core/fiscal/brackets";
import {
  CONTRACT_TYPES,
  DISABILITY_GRADES,
  JOINT_RETURN_OPTIONS,
  PAYMENT_COUNTS,
  type ContractType,
  type DisabilityGrade,
  type JointReturnOption,
  type PaymentCount,
} from "@sextante/core/fiscal/irpf";
import { SELECTABLE_REGIONS, toSupportedRegion, type RegionSelection } from "@sextante/core/fiscal/regions";
import { useFormat } from "@/shared/format/use-format";
import RegionSelectField from "./RegionSelectField";
import SelectField from "@/shared/ui/SelectField";
import Stat from "@/shared/ui/Stat";
import Notice from "@/shared/ui/Notice";
import CalculatorLayout from "@/features/calculators/components/CalculatorLayout";
import { useBoundNumberField, useBoundOptionField } from "./CalculatorState";
import NumField from "./NumField";
import { useInputs } from "./use-inputs";
import StatGrid from "@/shared/ui/StatGrid";

export default function PayrollWithholdingCalculator() {
  const t = useTranslations("calc.irpf-nomina");
  const { formatEUR, formatEURCents, formatPercent } = useFormat();
  // Payslip details
  const grossAnnual = useBoundNumberField("grossAnnual", 30000);
  const payments = useBoundOptionField<PaymentCount>("payments", "14", PAYMENT_COUNTS);
  const contractType = useBoundOptionField<ContractType>("contractType", "indefinido", CONTRACT_TYPES);
  const region = useBoundOptionField<RegionSelection>("region", "", SELECTABLE_REGIONS);
  const pensionContribution = useBoundNumberField("pensionContribution", 0);
  // Personal and family situation
  const age = useBoundNumberField("age", 30);
  const jointReturn = useBoundOptionField<JointReturnOption>("jointReturn", "no", JOINT_RETURN_OPTIONS);
  const children = useBoundNumberField("children", 0);
  const childrenUnder3 = useBoundNumberField("childrenUnder3", 0);
  const ascendants = useBoundNumberField("ascendants", 0);
  const disability = useBoundOptionField<DisabilityGrade>("disability", "none", DISABILITY_GRADES);

  const inputs = useInputs({
    grossAnnual,
    payments,
    contractType,
    region,
    pensionContribution,
    age,
    jointReturn,
    children,
    childrenUnder3,
    ascendants,
    disability,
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
          <NumField field={age} min={16} max={120} step={1} />
          <SelectField
            label={t("jointReturn")}
            value={jointReturn.value}
            onChange={jointReturn.set}
            options={[
              { value: "no", label: t("jointNo") },
              { value: "yes", label: t("jointYes") },
            ]}
            help={t("help.jointReturn")}
          />
          <NumField field={children} min={0} step={1} />
          <NumField field={childrenUnder3} min={0} step={1} />
          <NumField field={ascendants} min={0} step={1} />
          <SelectField
            label={t("disability")}
            value={disability.value}
            onChange={disability.set}
            options={[
              { value: "none", label: t("disabilityNone") },
              { value: "g33", label: t("disability33") },
              { value: "g65", label: t("disability65") },
            ]}
            help={t("help.disability")}
          />
        </>
      }
      results={
        <StatGrid columns={3}>
          <Stat label={t("withholdingRate")} value={formatPercent(result.withholdingRate)} highlight />
          <Stat label={t("withholdingPerPayment")} value={formatEURCents(result.withholdingPerPayment)} />
          <Stat label={t("netPerPayment")} value={formatEURCents(result.netPerPayment)} />
          <Stat label={t("annualWithholding")} value={formatEUR(result.annualWithholding)} />
          <Stat label={t("socialSecurityPerPayment")} value={formatEURCents(result.socialSecurityPerPayment)} />
          <Stat label={t("grossPerPayment")} value={formatEURCents(result.grossPerPayment)} />
        </StatGrid>
      }
    />
  );
}
