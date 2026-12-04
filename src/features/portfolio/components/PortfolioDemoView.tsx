import { useTranslations } from "next-intl";

import DemoPortfolio from "./DemoPortfolio";

/**
 * The demo page's content: a server component (only translated text) around the client island
 * that renders the sample with the real portfolio components.
 */
export default function PortfolioDemoView() {
  const t = useTranslations("portfolio.demo");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">{t("title")}</h1>
        <p className="max-w-3xl text-muted">{t("intro")}</p>
      </div>
      <DemoPortfolio />
    </div>
  );
}
