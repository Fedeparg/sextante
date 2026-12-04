"use client";

import { useTranslations } from "next-intl";

import { SUPPORTED_CURRENCIES } from "@sextante/core/contracts";
import { useFormat } from "@/shared/format/use-format";
import { usePortfolioData } from "./PortfolioDataProvider";

/** Currency the portfolio's amounts are shown in (the total, the history, the composition). */
export default function DisplayCurrencySelect({ className = "" }: { className?: string }) {
  const t = useTranslations("portfolio.summary");
  const { currencyLabel } = useFormat();
  const { display, setDisplay } = usePortfolioData();

  return (
    <label className={`flex items-center gap-2 text-sm text-muted ${className}`}>
      {t("displayIn")}
      <select
        value={display}
        onChange={(e) => setDisplay(e.target.value)}
        className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-foreground outline-hidden focus:border-brand focus:ring-2 focus:ring-brand/30"
      >
        {SUPPORTED_CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {currencyLabel(c)}
          </option>
        ))}
      </select>
    </label>
  );
}
