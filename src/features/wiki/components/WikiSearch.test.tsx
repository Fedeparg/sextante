import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";
import type { WikiSearchEntry } from "../model/search";

import WikiSearch from "./WikiSearch";

const MESSAGES = { es, en } as const;

const ENTRIES: readonly WikiSearchEntry[] = [
  {
    slug: "inflacion-y-poder-adquisitivo",
    title: "Inflación y poder adquisitivo",
    description: "Por qué tu dinero vale menos cada año.",
    keywords: [],
    headings: [],
  },
  {
    slug: "regla-del-4",
    title: "La regla del 4 %",
    description: "Cuánto necesitas para vivir de tus inversiones.",
    keywords: [],
    headings: ["Qué es la tasa de retiro segura"],
  },
];

function renderSearch(locale: "es" | "en") {
  return renderWithIntl(
    <WikiSearch entries={ENTRIES}>
      <p>Full index</p>
    </WikiSearch>,
    { locale },
  );
}

describe.each(["es", "en"] as const)("WikiSearch in %s", (locale) => {
  const texts = MESSAGES[locale].wiki.search;

  it("shows the full index until something is typed", () => {
    renderSearch(locale);

    expect(screen.getByRole("searchbox", { name: texts.label })).toHaveValue("");
    expect(screen.getByText("Full index")).toBeInTheDocument();
  });

  it("lists the matching articles as links, ignoring accents, and announces the count", () => {
    renderSearch(locale);

    fireEvent.change(screen.getByRole("searchbox", { name: texts.label }), { target: { value: "inflacion" } });

    expect(screen.queryByText("Full index")).not.toBeInTheDocument();
    const results = screen.getByRole("list");
    const link = within(results).getByRole("link", { name: /Inflación y poder adquisitivo/ });
    expect(link).toHaveAttribute("href", expect.stringMatching(/\/aprende\/inflacion-y-poder-adquisitivo$/));
    // The page's <h1> is followed by the results, so their titles are the next level down.
    expect(within(link).getByRole("heading", { level: 2 })).toHaveTextContent("Inflación y poder adquisitivo");
    expect(screen.getByRole("status")).toHaveTextContent(locale === "es" ? "1 guía coincide" : "1 guide matches");
  });

  it("names the section that matched when only a heading did", () => {
    renderSearch(locale);

    fireEvent.change(screen.getByRole("searchbox", { name: texts.label }), { target: { value: "retiro segura" } });

    const prefix = locale === "es" ? "Sección:" : "Section:";
    expect(screen.getByText(`${prefix} Qué es la tasa de retiro segura`)).toBeInTheDocument();
  });

  it("says so when nothing matches", () => {
    renderSearch(locale);

    fireEvent.change(screen.getByRole("searchbox", { name: texts.label }), { target: { value: "zzz" } });

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      locale === "es" ? "Ninguna guía coincide con tu búsqueda." : "No guide matches your search.",
    );
  });
});
