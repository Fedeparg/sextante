import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

import StartHere from "./StartHere";

const MESSAGES = { es, en } as const;

const ARTICLES = [
  { slug: "presupuesto-50-30-20", title: "Presupuesto 50/30/20", description: "Organiza tu dinero." },
  { slug: "interes-compuesto", title: "Interés compuesto", description: "El motor del ahorro." },
];

describe.each(["es", "en"] as const)("StartHere in %s", (locale) => {
  it("lists the newcomer path in order under its own heading", () => {
    renderWithIntl(<StartHere articles={ARTICLES} />, { locale });

    const region = screen.getByRole("region", { name: MESSAGES[locale].wiki.startHere.title });
    const steps = within(region).getAllByRole("link");
    expect(steps.map((link) => link.getAttribute("href"))).toEqual([
      expect.stringMatching(/\/aprende\/presupuesto-50-30-20$/),
      expect.stringMatching(/\/aprende\/interes-compuesto$/),
    ]);
    expect(within(region).getByRole("list").tagName).toBe("OL");
  });

  it("renders nothing without articles", () => {
    const { container } = renderWithIntl(<StartHere articles={[]} />, { locale });
    expect(container).toBeEmptyDOMElement();
  });
});
