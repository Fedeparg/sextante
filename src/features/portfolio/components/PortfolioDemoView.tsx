import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formatIsoDate } from "@/shared/format/format";
import { DEMO_AS_OF } from "@/features/portfolio/demo/sample";
import DemoPortfolio from "./DemoPortfolio";

/** Id of the banner's heading, which names it. A page has a single demo banner. */
const BANNER_TITLE_ID = "portfolio-demo-banner";

/**
 * The demo page's content: a server component (only translated text) around the client island
 * that renders the sample with the real portfolio components. The banner says the data is
 * fictitious and read-only, and leads to signing up and to the portfolio guide.
 */
export default function PortfolioDemoView() {
  const t = useTranslations("portfolio.demo");
  const tCommon = useTranslations("common");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">{t("title")}</h1>
        <p className="max-w-3xl text-muted">{t("intro")}</p>
      </div>

      <div
        role="note"
        aria-labelledby={BANNER_TITLE_ID}
        className="flex flex-col gap-4 rounded-2xl border border-brand/40 bg-brand-soft p-5 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex max-w-3xl flex-col gap-1">
          <p id={BANNER_TITLE_ID} className="font-semibold text-foreground">
            {t("bannerLabel")}
          </p>
          <p className="text-sm text-foreground">{t("bannerBody", { date: formatIsoDate(DEMO_AS_OF) })}</p>
          <p className="text-sm text-foreground">{t("bannerReadOnly")}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/entrar"
            className="inline-flex h-11 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-brand-fg transition hover:opacity-90"
          >
            {t("ctaSignUp")}
          </Link>
          <Link
            href="/aprende/guia-de-la-cartera"
            className="inline-flex h-11 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium text-foreground transition hover:bg-surface-2"
          >
            {t("ctaGuide")}
          </Link>
        </div>
      </div>

      <DemoPortfolio />

      <p className="text-xs text-muted">{tCommon("disclaimerShort")}</p>
    </div>
  );
}
