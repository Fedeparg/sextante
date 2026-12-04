import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";

import RouteMessages from "@/i18n/RouteMessages";

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

/**
 * All of `/portfolio/*` (tabs, import, account, demo) shares the portfolio client messages. The
 * locale is set here too: a layout renders independently of its page, and without it next-intl
 * reads the locale from the request headers, which would make the public demo dynamic.
 */
export default async function PortfolioLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <RouteMessages route="portfolio">{children}</RouteMessages>;
}
