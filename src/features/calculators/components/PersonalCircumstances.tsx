"use client";

import { useTranslations } from "next-intl";
import {
  DISABILITY_GRADES,
  JOINT_RETURN_OPTIONS,
  type DisabilityGrade,
  type JointReturnOption,
} from "@sextante/core/fiscal/irpf";
import SelectField from "@/shared/ui/SelectField";
import { useBoundNumberField, useBoundOptionField, useCalculatorSlug } from "./CalculatorState";
import NumField from "./NumField";

/**
 * The personal and family circumstances that the three income-tax (IRPF) calculators (net
 * salary, payroll withholding, self-employed) ask for with the same URL keys and defaults.
 *
 * A custom hook, not a component that owns its state: the calculator needs the values for its
 * own computation (it spreads them into `useInputs`), and a hook is how React lets several
 * components reuse the same group of state hooks. The six fields register in the order below
 * (payroll's and self-employed's original order; net salary used to declare `jointReturn` after
 * `disability`). Registration order only decides the order of keys in a saved scenario's JSON
 * and of parameters newly written to the URL; values and their decoding do not depend on it.
 */
export function usePersonalCircumstances() {
  const age = useBoundNumberField("age", 30);
  const jointReturn = useBoundOptionField<JointReturnOption>("jointReturn", "no", JOINT_RETURN_OPTIONS);
  const children = useBoundNumberField("children", 0);
  const childrenUnder3 = useBoundNumberField("childrenUnder3", 0);
  const ascendants = useBoundNumberField("ascendants", 0);
  const disability = useBoundOptionField<DisabilityGrade>("disability", "none", DISABILITY_GRADES);
  return { age, jointReturn, children, childrenUnder3, ascendants, disability };
}

type Props = {
  fields: ReturnType<typeof usePersonalCircumstances>;
};

/**
 * The inputs for `usePersonalCircumstances`. Labels and help come from the calculator's own
 * namespace (`calc.<slug>`), where each of the three calculators keeps its copy of these texts.
 */
export function PersonalCircumstancesFields({ fields }: Props) {
  const calculatorSlug = useCalculatorSlug();
  const t = useTranslations(`calc.${calculatorSlug}`);
  const { age, jointReturn, children, childrenUnder3, ascendants, disability } = fields;

  return (
    <>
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
  );
}
