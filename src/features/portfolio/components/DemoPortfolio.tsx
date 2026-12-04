"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import type { IncomeEvent } from "@sextante/core/fiscal/income";
import type { PendingNegative } from "@sextante/core/fiscal/savings-base";
import { buildDemoPortfolio } from "@/features/portfolio/demo/build";
import { PortfolioDemoProvider } from "@/features/portfolio/portfolio-demo";
import DisplayCurrencySelect from "./DisplayCurrencySelect";
import { StaticPortfolioDataProvider } from "./PortfolioDataProvider";
import PortfolioSummaryTab from "./PortfolioSummaryTab";
import PositionsBrowser from "./PositionsBrowser";
import RealisedGainsReport from "./RealisedGainsReport";

/** Built once per page load: the sample is static and deterministic. */
const DEMO = buildDemoPortfolio();
/** The sample has no dividends or interest, and no losses carried from earlier years. */
const NO_INCOME: IncomeEvent[] = [];
const NO_PENDING_BALANCES: PendingNegative[] = [];

/**
 * The public, read-only portfolio demo: the real portfolio components fed with the static sample
 * instead of the API (see `PortfolioDemoProvider` and `StaticPortfolioDataProvider`). It needs no
 * account and makes no network calls.
 */
export default function DemoPortfolio() {
  const t = useTranslations("portfolio.demo");
  const tTax = useTranslations("portfolio.taxReturn");
  const summaryId = useId();
  const positionsId = useId();
  const taxId = useId();

  return (
    <PortfolioDemoProvider demo={DEMO}>
      <StaticPortfolioDataProvider
        positions={DEMO.positions}
        prices={DEMO.prices}
        rates={DEMO.rates}
        fxAsOf={DEMO.asOf}
      >
        {/* The summary and tax titles are labels, not headings: the components inside already
            open with their own <h2> ("Valor actual", "Ventas del ejercicio"…), as on the private
            tabs, and a heading around them at the same level would flatten the outline. Each
            <section> is still a region named by its title. */}
        <div className="flex flex-col gap-10">
          <section aria-labelledby={summaryId} className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p id={summaryId} className="text-xl font-semibold text-foreground">
                {t("summaryTitle")}
              </p>
              <DisplayCurrencySelect />
            </div>
            <PortfolioSummaryTab />
          </section>

          <section aria-labelledby={positionsId} className="flex flex-col gap-4">
            <h2 id={positionsId} className="text-xl font-semibold text-foreground">
              {t("positionsTitle")}
            </h2>
            <PositionsBrowser />
          </section>

          <section aria-labelledby={taxId} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p id={taxId} className="text-xl font-semibold text-foreground">
                {tTax("title")}
              </p>
              <p className="text-sm text-muted">{tTax("subtitle")}</p>
            </div>
            <RealisedGainsReport
              positions={DEMO.realisedGains.positions}
              income={NO_INCOME}
              pendingBalances={NO_PENDING_BALANCES}
              assetClasses={DEMO.realisedGains.assetClasses}
              rates={DEMO.realisedGains.rates}
              ratesLoaded
            />
          </section>
        </div>
      </StaticPortfolioDataProvider>
    </PortfolioDemoProvider>
  );
}
