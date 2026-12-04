"use client";

import { useTranslations } from "next-intl";
import TimeSeriesChart, { type SeriesDef } from "@/shared/charts/TimeSeriesChart";
import BreakdownDonut from "@/shared/charts/BreakdownDonut";
import { useCalculatorSlug } from "./CalculatorState";

/** A year of a growth projection: the balance, what was put in and what it earned. */
type GrowthPoint = { year: number; value: number; contributed: number; interest: number };

type Props<T extends GrowthPoint> = {
  series: readonly T[];
  /** The two parts of the donut; `null` hides it (e.g. a FIRE target that is never reached). */
  totals: { contributed: number; interest: number } | null;
  /** Names of the two parts; the generic `chart.contributed` / `chart.interest` by default. */
  names?: { contributed: string; interest: string };
  /** Reference lines drawn over the stack (real value, FIRE target…). */
  lines?: readonly SeriesDef<T>[];
};

/**
 * The pair of charts shared by the growth calculators (compound and simple interest,
 * retirement, FIRE, staking): the yearly stack "contributed + interest" and the donut splitting
 * the total. Like `<NumField>`, the titles follow a convention in the calculator's namespace
 * (`chartTitle`, `donutTitle`, `donutCenter`), so the five calculators cannot drift apart in
 * colours or keys.
 */
export default function GrowthCharts<T extends GrowthPoint>({ series, totals, names, lines }: Props<T>) {
  const calculatorSlug = useCalculatorSlug();
  const t = useTranslations(`calc.${calculatorSlug}`);
  const tc = useTranslations("chart");
  const contributedName = names?.contributed ?? tc("contributed");
  const interestName = names?.interest ?? tc("interest");

  return (
    <>
      <TimeSeriesChart
        title={t("chartTitle")}
        data={series}
        xKey="year"
        stack={[
          { key: "contributed", name: contributedName, color: "var(--brand)" },
          { key: "interest", name: interestName, color: "var(--accent)" },
        ]}
        lines={lines}
        valueKey="value"
        contributedKey="contributed"
        interestKey="interest"
      />

      {totals && (
        <BreakdownDonut
          title={t("donutTitle")}
          centerLabel={t("donutCenter")}
          data={[
            { name: contributedName, value: totals.contributed, color: "var(--brand)" },
            { name: interestName, value: totals.interest, color: "var(--accent)" },
          ]}
        />
      )}
    </>
  );
}
