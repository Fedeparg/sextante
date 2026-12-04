"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

const sectionClass = "rounded-2xl border border-border bg-surface p-6";

/** How to get Trade Republic's transaction export, and what is and is not imported from it. */
export function TradeRepublicGuide() {
  const t = useTranslations("portfolio.import");
  const uid = useId();
  return (
    <>
      <section aria-labelledby={`${uid}-howto`} className={sectionClass}>
        <h2 id={`${uid}-howto`} className="text-lg font-semibold text-foreground">
          {t("howTo.title")}
        </h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          <li>{t("howTo.step1")}</li>
          <li>{t("howTo.step2")}</li>
          <li>{t("howTo.step3")}</li>
          <li>{t("howTo.step4")}</li>
        </ol>
        <p className="mt-3 text-sm text-muted">{t("howTo.fullHistory")}</p>
      </section>

      <section aria-labelledby={`${uid}-scope`} className={sectionClass}>
        <h2 id={`${uid}-scope`} className="text-lg font-semibold text-foreground">
          {t("scope.title")}
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground">
          <li>{t("scope.included")}</li>
          <li>{t("scope.notYet")}</li>
          <li>{t("scope.derivatives")}</li>
          <li>{t("scope.migrations")}</li>
          <li>{t("scope.tax")}</li>
        </ul>
        <p className="mt-3 text-sm text-muted">{t("privacy")}</p>
      </section>
    </>
  );
}

/** How to get DEGIRO's transactions export, and what is and is not imported from it. */
export function DegiroGuide() {
  const t = useTranslations("portfolio.import.degiro");
  const uid = useId();
  return (
    <>
      <section aria-labelledby={`${uid}-howto`} className={sectionClass}>
        <h2 id={`${uid}-howto`} className="text-lg font-semibold text-foreground">
          {t("howTo.title")}
        </h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          <li>{t("howTo.step1")}</li>
          <li>{t("howTo.step2")}</li>
          <li>{t("howTo.step3")}</li>
          <li>{t("howTo.step4")}</li>
        </ol>
        <p className="mt-3 text-sm text-muted">{t("howTo.fullHistory")}</p>
      </section>

      <section aria-labelledby={`${uid}-scope`} className={sectionClass}>
        <h2 id={`${uid}-scope`} className="text-lg font-semibold text-foreground">
          {t("scope.title")}
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground">
          <li>{t("scope.included")}</li>
          <li>{t("scope.fees")}</li>
          <li>{t("scope.notYet")}</li>
          <li>{t("scope.assetClass")}</li>
          <li>{t("scope.strict")}</li>
        </ul>
        <p className="mt-3 text-sm text-muted">{t("privacy")}</p>
      </section>
    </>
  );
}
