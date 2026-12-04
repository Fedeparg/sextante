"use client";

import { useTranslations } from "next-intl";

import { dailyMovers } from "@sextante/core/portfolio/positions";
import { Link } from "@/i18n/navigation";
import { usePortfolioDemo } from "@/features/portfolio/portfolio-demo";
import { signedTone } from "@/shared/format/signed-tone";
import { useFormat } from "@/shared/format/use-format";
import type { PriceInfo, Position } from "@sextante/core/portfolio/types";

type Props = {
  positions: Position[];
  prices: Record<string, PriceInfo>;
};

/** Positions named in the strip. */
const MOVERS = 3;

/**
 * Strip with the positions that moved the most in the last session and the link to the full
 * list. It is the price change vs the previous close (see `dailyMovers`).
 */
export default function PortfolioMovers({ positions, prices }: Props) {
  const t = useTranslations("portfolio.movers");
  const { formatSignedPercent } = useFormat();
  const movers = dailyMovers(positions, prices, MOVERS);
  const open = positions.filter((p) => p.quantity > 0 && !p.isDerivative).length;
  // In the demo the full list is further down the same page, and the Positions tab needs an account.
  const demo = usePortfolioDemo();

  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface px-6 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      {movers.length > 0 ? (
        <p className="text-foreground">
          <span className="font-semibold">{t("title")}</span>{" "}
          {movers.map((move, index) => (
            <span key={move.id}>
              {index > 0 && <span className="text-muted"> · </span>}
              {move.name}{" "}
              <span className={signedTone(move.changePct, "text-muted")}>
                {formatSignedPercent(Math.round(move.changePct * 10) / 10)}
              </span>
            </span>
          ))}
        </p>
      ) : (
        <p className="text-muted">{t("none")}</p>
      )}
      {!demo && (
        <Link
          href="/portfolio/posiciones"
          className="shrink-0 font-medium text-brand underline-offset-2 hover:underline"
        >
          {t("seeAll", { count: open })}
        </Link>
      )}
    </section>
  );
}
