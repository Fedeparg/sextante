"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import { buildDemoPortfolio } from "@/features/portfolio/demo/build";
import { PortfolioDemoProvider } from "@/features/portfolio/portfolio-demo";
import DisplayCurrencySelect from "./DisplayCurrencySelect";
import { StaticPortfolioDataProvider } from "./PortfolioDataProvider";
import PortfolioSummaryTab from "./PortfolioSummaryTab";

/** Built once per page load: the sample is static and deterministic. */
const DEMO = buildDemoPortfolio();

/**
 * The public, read-only portfolio demo: the real portfolio components fed with the static sample
 * instead of the API (see `PortfolioDemoProvider` and `StaticPortfolioDataProvider`). It needs no
 * account and makes no network calls.
 */
export default function DemoPortfolio() {
  const t = useTranslations("portfolio.demo");
  const summaryId = useId();

  return (
    <PortfolioDemoProvider demo={DEMO}>
      <StaticPortfolioDataProvider
        positions={DEMO.positions}
        prices={DEMO.prices}
        rates={DEMO.rates}
        fxAsOf={DEMO.asOf}
      >
        <div className="flex flex-col gap-10">
          <section aria-labelledby={summaryId} className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id={summaryId} className="text-xl font-semibold text-foreground">
                {t("summaryTitle")}
              </h2>
              <DisplayCurrencySelect />
            </div>
            <PortfolioSummaryTab />
          </section>
        </div>
      </StaticPortfolioDataProvider>
    </PortfolioDemoProvider>
  );
}
