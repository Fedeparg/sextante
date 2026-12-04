import type { MetadataRoute } from "next";

import { PORTFOLIO_DEMO_HREF } from "@/features/portfolio/demo/href";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/types";
import { absoluteUrl } from "@/shared/seo/site";

// Crawlable but non-indexable pages (/gracias, /auth/verify) are not listed: they carry
// `noindex` in their metadata, and a `Disallow` would stop Google from seeing it.
export default function robots(): MetadataRoute.Robots {
  const privatePaths = ["/portfolio", "/entrar", "/oauth"];
  // The demo is the one public page under `/portfolio`: crawlers apply the most specific (longest)
  // matching rule, so this Allow wins over the `/portfolio` Disallow.
  const publicPaths = [PORTFOLIO_DEMO_HREF];
  const withLocales = (paths: string[]) => [
    ...paths,
    ...LOCALES.filter((locale) => locale !== DEFAULT_LOCALE).flatMap((locale) => paths.map((p) => `/${locale}${p}`)),
  ];
  const disallow = ["/api/", ...withLocales(privatePaths)];

  return {
    rules: { userAgent: "*", allow: ["/", ...withLocales(publicPaths)], disallow },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
