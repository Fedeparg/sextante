import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import RouteMessages from "@/i18n/RouteMessages";
import StartHere from "@/features/wiki/components/StartHere";
import WikiSearch from "@/features/wiki/components/WikiSearch";
import { getIndexedArticles, toSearchEntry, WIKI_LEVELS, type ArticleMeta } from "@/features/wiki/content";
import { START_HERE_SLUGS } from "@/features/wiki/start-here";
import { buildMetadata } from "@/shared/seo/seo";

// ISR: content is read from Markdown files at runtime; it is revalidated every
// hour and on demand via /api/revalidate, so editing the wiki on the server
// does not require a redeploy.
export const revalidate = 3600;

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "wiki" });
  return buildMetadata({
    locale,
    path: "/aprende",
    og: { kind: "page", page: "learn" },
    title: t("heading"),
    description: t("subheading"),
  });
}

export default async function LearnIndexPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("wiki");

  const articles = await getIndexedArticles(locale);
  const bySlug = new Map(articles.map((article) => [article.slug, article]));
  const startHere = START_HERE_SLUGS.flatMap((slug) => bySlug.get(slug) ?? []);
  const byLevel = WIKI_LEVELS.map((level) => ({
    level,
    items: articles.filter((article) => article.level === level),
  })).filter((group) => group.items.length > 0);

  // Outermost, as `route-namespaces.test.ts` requires: only the search box is a client component.
  return (
    <RouteMessages route="aprende">
      <section className="mx-auto max-w-4xl px-4 py-10">
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{t("heading")}</h1>
        <p className="mt-3 max-w-2xl text-muted">{t("subheading")}</p>

        {articles.length === 0 ? (
          <p className="mt-8 text-muted">{t("empty")}</p>
        ) : (
          // The search box heads the page; while it holds a query, its results replace the
          // newcomer path and the full index below it.
          <WikiSearch entries={articles.map(toSearchEntry)}>
            <StartHere articles={startHere} />
            <div className="mt-10 space-y-10">
              {byLevel.map((group) => (
                <div key={group.level}>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
                    {t(`level.${group.level}`)}
                  </h2>
                  <ul className="mt-4 grid gap-4 sm:grid-cols-2">
                    {group.items.map((article) => (
                      <ArticleCard key={article.slug} article={article} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </WikiSearch>
        )}
      </section>
    </RouteMessages>
  );
}

function ArticleCard({ article }: { article: ArticleMeta }) {
  return (
    <li>
      <Link
        href={`/aprende/${article.slug}`}
        className="block h-full rounded-xl border border-border bg-surface p-5 transition-colors hover:border-brand"
      >
        <h3 className="font-semibold text-foreground">{article.title}</h3>
        <p className="mt-2 text-sm text-muted">{article.description}</p>
      </Link>
    </li>
  );
}
