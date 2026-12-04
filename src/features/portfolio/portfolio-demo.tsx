"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { PortfolioHistoryDto } from "@sextante/core/portfolio/types";
import { historyPath } from "@/features/portfolio/api";
import { NO_STORE } from "@/shared/api/client";
import { useApiQuery, type ApiQueryState } from "@/shared/api/use-api-query";
import { useTodayUtc } from "@/shared/ui/use-today-utc";

/**
 * What the public demo replaces in the portfolio components: the data the API would serve and the
 * account behind it. Outside the demo there is no provider and every component behaves as usual,
 * so this is a seam, not a second implementation: the demo renders the real components.
 */
export type PortfolioDemo = {
  /** The sample's "today" (`YYYY-MM-DD`): its prices, rates and history stop there. */
  asOf: string;
  /** The daily history in `display`, as `GET /api/portfolio/history?days=…&display=…` serves it. */
  history: (days: number, display: string) => PortfolioHistoryDto;
};

const PortfolioDemoContext = createContext<PortfolioDemo | null>(null);

/** Marks the subtree as the read-only demo, with its static data. */
export function PortfolioDemoProvider({ demo, children }: { demo: PortfolioDemo; children: ReactNode }) {
  return <PortfolioDemoContext.Provider value={demo}>{children}</PortfolioDemoContext.Provider>;
}

/**
 * The demo, or `null` in the real portfolio. Components use it to leave out what needs an account:
 * controls that write, links to private pages and data that only the API has.
 */
export function usePortfolioDemo(): PortfolioDemo | null {
  return useContext(PortfolioDemoContext);
}

/**
 * "Today" for the portfolio: the real date (UTC), or the sample's in the demo, so its year-to-date
 * gain, its history and its default tax year do not drift as real time passes.
 */
export function usePortfolioToday(): string {
  const today = useTodayUtc();
  return usePortfolioDemo()?.asOf ?? today;
}

/**
 * The portfolio's daily history: from the API, or from the sample in the demo. Both hooks run on
 * every render (the rules of hooks); in the demo the API query gets a `null` path, which loads
 * nothing.
 */
export function usePortfolioHistory(days: number, display: string): ApiQueryState<PortfolioHistoryDto> {
  const demo = usePortfolioDemo();
  const query = useApiQuery<PortfolioHistoryDto>(demo ? null : historyPath(days, display), { init: NO_STORE });
  const sample = useMemo(() => (demo ? demo.history(days, display) : null), [demo, days, display]);
  return sample ? { status: "ready", data: sample } : query;
}
