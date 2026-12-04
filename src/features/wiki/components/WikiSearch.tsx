"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { searchWiki, type WikiSearchEntry } from "../model/search";

type Props = {
  entries: readonly WikiSearchEntry[];
  /** The full index, rendered on the server: shown while the box is empty and without JavaScript. */
  children: React.ReactNode;
};

/**
 * Search box over the wiki index. The query lives in local state, not in the URL: reading search
 * params would make the index page dynamic and lose its static, revalidated render.
 */
export default function WikiSearch({ entries, children }: Props) {
  const t = useTranslations("wiki.search");
  const [query, setQuery] = useState("");
  const inputId = useId();
  const hits = useMemo(() => searchWiki(entries, query), [entries, query]);
  const searching = query.trim() !== "";

  return (
    <div className="mt-10">
      <label htmlFor={inputId} className="text-sm font-medium text-foreground">
        {t("label")}
      </label>
      <input
        id={inputId}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("placeholder")}
        autoComplete="off"
        className="mt-2 w-full rounded-xl border border-border bg-surface px-4 py-3 text-foreground outline-hidden transition-colors focus:border-brand focus:ring-2 focus:ring-brand/20"
      />
      {/* Always mounted so screen readers announce each new count as the user types. */}
      <p role="status" className={searching ? "mt-3 text-sm text-muted" : "sr-only"}>
        {searching ? t("results", { count: hits.length }) : ""}
      </p>

      {!searching ? (
        children
      ) : hits.length > 0 ? (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {hits.map(({ entry, matchedHeading }) => (
            <li key={entry.slug}>
              <Link
                href={`/aprende/${entry.slug}`}
                className="block h-full rounded-xl border border-border bg-surface p-5 transition-colors hover:border-brand"
              >
                <h2 className="font-semibold text-foreground">{entry.title}</h2>
                {matchedHeading && (
                  <p className="mt-1 text-xs font-medium text-brand">
                    {t("matchedHeading", { heading: matchedHeading })}
                  </p>
                )}
                <p className="mt-2 text-sm text-muted">{entry.description}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
