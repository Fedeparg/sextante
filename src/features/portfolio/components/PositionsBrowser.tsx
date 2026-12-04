"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import {
  countByFilter,
  matchesQuery,
  positionFilterOf,
  POSITION_FILTERS,
  type PositionFilter,
} from "@sextante/core/portfolio/positions";
import ToggleGroup from "@/shared/ui/ToggleGroup";
import DerivativesNotice from "./DerivativesNotice";
import PortfolioExport from "./PortfolioExport";
import { usePortfolioData, usePortfolioFreshness } from "./PortfolioDataProvider";
import PositionList from "./PositionList";

type Props = {
  /** Position whose detail is open, or null. */
  selectedId?: string | null;
  /** Opens a position's detail; without it the list is read-only (the public demo). */
  onSelect?: (id: string) => void;
  /** Id of the detail panel the rows control. */
  panelId?: string;
};

/**
 * The position list with its search, its open/closed/derivatives filter and the CSV download.
 * Everything here only reads what is on screen, so the read-only demo reuses it as is.
 */
export default function PositionsBrowser({ selectedId = null, onSelect, panelId }: Props) {
  const t = useTranslations("portfolio");
  const { positions, prices, rates, display, agg } = usePortfolioData();
  const { pendingIds } = usePortfolioFreshness();
  const [filter, setFilter] = useState<PositionFilter>("open");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => countByFilter(positions), [positions]);
  const listed = useMemo(
    () => positions.filter((p) => positionFilterOf(p) === filter && matchesQuery(p, query)),
    [positions, filter, query],
  );

  if (positions.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-8 text-center">
        <p className="text-foreground">{t("empty.title")}</p>
        <p className="mt-1 text-sm text-muted">{t("empty.body")}</p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block">
            <span className="sr-only">{t("positions.searchLabel")}</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("positions.searchPlaceholder")}
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm text-foreground outline-hidden focus:border-brand focus:ring-2 focus:ring-brand/30 sm:w-72"
            />
          </label>
          <ToggleGroup
            label={t("positions.filterLabel")}
            value={filter}
            options={POSITION_FILTERS.map((option) => ({
              value: option,
              label: (
                <>
                  {t(`positions.filter.${option}`)} <span className="tabular-nums">{counts[option]}</span>
                </>
              ),
            }))}
            onChange={setFilter}
            layout="fillOnMobile"
          />
        </div>
        <PortfolioExport positions={positions} prices={prices} rates={rates} display={display} />
      </div>

      {filter === "derivatives" && counts.derivatives > 0 && <DerivativesNotice />}

      {listed.length > 0 ? (
        <PositionList
          positions={listed}
          prices={prices}
          rates={rates}
          display={display}
          total={agg.marketValue}
          selectedId={selectedId}
          onSelect={onSelect}
          pendingIds={pendingIds}
          panelId={panelId}
        />
      ) : (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted">
          {query.trim() ? t("positions.noMatches") : t(`positions.empty.${filter}`)}
        </p>
      )}
    </div>
  );
}
