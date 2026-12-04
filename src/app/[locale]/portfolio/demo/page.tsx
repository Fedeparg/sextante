import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { buildMetadata } from "@/shared/seo/seo";
import { PORTFOLIO_DEMO_HREF } from "@/features/portfolio/demo/href";
import PortfolioDemoView from "@/features/portfolio/components/PortfolioDemoView";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portfolio.demo" });
  return buildMetadata({
    locale,
    path: PORTFOLIO_DEMO_HREF,
    title: t("metaTitle"),
    description: t("metaDescription"),
    // The portfolio guide's card: it describes the same product.
    og: { kind: "article", slug: "guia-de-la-cartera" },
  });
}

/**
 * Public, read-only demo of the portfolio. It lives outside the `(tabs)` group on purpose: that
 * group's layout requires a session, and this page must work for anonymous visitors. It reads no
 * cookie and calls no API, so it can be rendered statically.
 */
export default async function PortfolioDemoPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PortfolioDemoView />;
}
