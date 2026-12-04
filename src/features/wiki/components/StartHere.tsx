import { useId } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

type Step = { slug: string; title: string; description: string };

/** Ordered reading path for newcomers at the top of the wiki index (see `START_HERE_SLUGS`). */
export default function StartHere({ articles }: { articles: readonly Step[] }) {
  const t = useTranslations("wiki.startHere");
  const headingId = useId();
  if (articles.length === 0) return null;

  return (
    <section aria-labelledby={headingId} className="mt-10 rounded-xl border border-brand bg-brand-soft p-5">
      <h2 id={headingId} className="text-lg font-semibold text-foreground">
        {t("title")}
      </h2>
      <p className="mt-1 text-sm text-muted">{t("intro")}</p>
      <ol className="mt-4 grid gap-3">
        {articles.map((article, index) => (
          <li key={article.slug} className="flex gap-3">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-brand-fg"
            >
              {index + 1}
            </span>
            <div>
              <Link href={`/aprende/${article.slug}`} className="font-medium text-foreground hover:text-brand">
                {article.title}
              </Link>
              <p className="text-sm text-muted">{article.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
