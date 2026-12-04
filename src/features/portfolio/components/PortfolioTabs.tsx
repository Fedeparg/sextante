"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import DisplayCurrencySelect from "./DisplayCurrencySelect";
import { usePortfolioData } from "./PortfolioDataProvider";

type Tab = {
  href: string;
  label: string;
  count?: number;
  /** Does the tab show amounts in the chosen currency? If not, the selector is hidden. */
  usesDisplay: boolean;
};

/**
 * Portfolio tab bar, with the currency selector on the right. It is navigation between pages
 * (each tab has its own URL, which can be linked and reloaded), not an ARIA `tablist`: that is
 * why they are links with `aria-current`. On mobile the bar scrolls horizontally.
 */
export default function PortfolioTabs() {
  const t = useTranslations("portfolio.tabs");
  const pathname = usePathname();
  const { positions } = usePortfolioData();

  const openPositions = positions.filter((p) => p.quantity > 0).length;
  const tabs: Tab[] = [
    { href: "/portfolio", label: t("summary"), usesDisplay: true },
    { href: "/portfolio/posiciones", label: t("positions"), count: openPositions, usesDisplay: true },
    { href: "/portfolio/declaracion", label: t("taxReturn"), usesDisplay: false },
    { href: "/portfolio/objetivo", label: t("goal"), usesDisplay: true },
  ];
  const active = tabs.find((tab) => tab.href === pathname);
  const activeRef = useRef<HTMLAnchorElement>(null);

  // On mobile the bar scrolls: the active tab is scrolled into view so it is not cut off.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <div className="flex flex-col-reverse gap-3 border-b border-border sm:flex-row sm:items-end sm:justify-between">
      <nav aria-label={t("label")} className="-mb-px flex overflow-x-auto sm:gap-1">
        {tabs.map((tab) => {
          const current = tab === active;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              ref={current ? activeRef : undefined}
              aria-current={current ? "page" : undefined}
              className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-2.5 py-3 text-sm whitespace-nowrap transition-colors sm:px-4 ${
                current
                  ? "border-brand font-semibold text-brand"
                  : "border-transparent text-muted hover:text-foreground"
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    current ? "bg-brand-soft text-brand" : "bg-surface-2 text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      {active?.usesDisplay !== false && <DisplayCurrencySelect className="self-end sm:pb-2" />}
    </div>
  );
}
