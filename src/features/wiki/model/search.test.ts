import { describe, expect, it } from "vitest";

import { extractHeadings, searchWiki, type WikiSearchEntry } from "./search";

const entry = (slug: string, fields: Partial<Omit<WikiSearchEntry, "slug">> = {}): WikiSearchEntry => ({
  slug,
  title: slug,
  description: "",
  keywords: [],
  headings: [],
  ...fields,
});

const ENTRIES: readonly WikiSearchEntry[] = [
  entry("inflacion", { title: "Inflación y poder adquisitivo", description: "Por qué tu dinero vale menos cada año." }),
  entry("regla-del-4", {
    title: "La regla del 4 %",
    description: "Cuánto necesitas para vivir de tus inversiones, con la inflación en cuenta.",
    headings: ["Qué es la tasa de retiro segura", "Limitaciones"],
  }),
  entry("fondos-vs-etf", { title: "Fondos indexados vs ETF", keywords: ["traspaso"] }),
  entry("fondos-pensiones", { title: "Planes de pensiones", description: "Fondos con ventaja fiscal." }),
];

const slugs = (query: string) => searchWiki(ENTRIES, query).map((hit) => hit.entry.slug);

describe("searchWiki", () => {
  it("ignores accents and case", () => {
    expect(slugs("INFLACION")).toContain("inflacion");
  });

  it("ranks a title match above a description match", () => {
    expect(slugs("inflación")).toEqual(["inflacion", "regla-del-4"]);
  });

  it("finds an article by one of its section headings and says which one matched", () => {
    const [hit, ...rest] = searchWiki(ENTRIES, "retiro segura");
    expect(rest).toEqual([]);
    expect(hit?.entry.slug).toBe("regla-del-4");
    expect(hit?.matchedHeading).toBe("Qué es la tasa de retiro segura");
  });

  it("finds an article by its keywords", () => {
    expect(slugs("traspaso")).toEqual(["fondos-vs-etf"]);
  });

  it("needs every word of the query to match", () => {
    expect(slugs("fondos etf")).toEqual(["fondos-vs-etf"]);
  });

  it("returns nothing for a blank query", () => {
    expect(searchWiki(ENTRIES, "   ")).toEqual([]);
  });
});

describe("extractHeadings", () => {
  it("keeps the level 2 and 3 headings as plain text, skipping the title and code blocks", () => {
    const markdown = [
      "# Title",
      "",
      "## The **4 %** rule",
      "Text with ## inside.",
      "```",
      "## not a heading",
      "```",
      "### Read [the study](https://example.com) and `code`",
      "#### Too deep",
    ].join("\n");
    expect(extractHeadings(markdown)).toEqual(["The 4 % rule", "Read the study and code"]);
  });
});
