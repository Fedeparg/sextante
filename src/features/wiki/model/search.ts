// Client-side wiki search. The index is small (titles, descriptions, keywords and section
// headings of a few dozen articles), built on the server from the Markdown files and sent with
// the page, so the search needs no service and no extra request.

import { normalizeForSearch } from "@/shared/search/normalize";

/** What the search knows about one article. */
export interface WikiSearchEntry {
  slug: string;
  title: string;
  description: string;
  keywords: readonly string[];
  /** Level 2 and 3 section headings, as plain text. */
  headings: readonly string[];
}

export interface WikiSearchHit {
  entry: WikiSearchEntry;
  /** The section that matched, when the title alone does not explain the hit. */
  matchedHeading?: string;
}

// Where a word is found decides the rank: a title hit beats a section hit, which beats the summary.
const WEIGHT = { title: 4, keywords: 3, heading: 2, description: 1 } as const;

/**
 * Articles matching every word of `query`, ignoring case and accents, best first (ties keep the
 * index order). A blank query matches nothing: the caller shows the full index instead.
 */
export function searchWiki(entries: readonly WikiSearchEntry[], query: string): WikiSearchHit[] {
  const words = normalizeForSearch(query).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [];

  const scored: { hit: WikiSearchHit; score: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    const title = normalizeForSearch(entry.title);
    const description = normalizeForSearch(entry.description);
    const keywords = normalizeForSearch(entry.keywords.join(" "));
    const headings = entry.headings.map((heading) => ({ heading, text: normalizeForSearch(heading) }));

    let score = 0;
    for (const word of words) {
      const best = Math.max(
        title.includes(word) ? WEIGHT.title : 0,
        keywords.includes(word) ? WEIGHT.keywords : 0,
        headings.some(({ text }) => text.includes(word)) ? WEIGHT.heading : 0,
        description.includes(word) ? WEIGHT.description : 0,
      );
      if (best === 0) return;
      score += best;
    }

    const titleExplains = words.every((word) => title.includes(word));
    const matchedHeading = titleExplains
      ? undefined
      : (
          headings.find(({ text }) => words.every((word) => text.includes(word))) ??
          headings.find(({ text }) => words.some((word) => text.includes(word)))
        )?.heading;
    scored.push({ hit: matchedHeading ? { entry, matchedHeading } : { entry }, score, index });
  });

  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map(({ hit }) => hit);
}

/**
 * Level 2 and 3 headings of a Markdown article as plain text. The level 1 heading repeats the
 * title, deeper levels are too fine-grained, and lines inside fenced code blocks are not headings.
 */
export function extractHeadings(markdown: string): string[] {
  const headings: string[] = [];
  let inFence = false;
  for (const line of markdown.split(/\r?\n/u)) {
    if (/^\s*(```|~~~)/u.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^#{2,3}\s+(.+?)\s*#*\s*$/u.exec(line);
    if (match?.[1]) headings.push(toPlainText(match[1]));
  }
  return headings;
}

/** Drops inline Markdown: links keep their text; emphasis and code marks go. */
const toPlainText = (inline: string): string =>
  inline
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/[*_`]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
