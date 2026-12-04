import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";
import Hero from "./Hero";

const MESSAGES = { es, en } as const;

describe("Hero", () => {
  it.each([
    ["es", ""],
    ["en", "/en"],
  ] as const)("invites the visitor to try the portfolio demo without an account (%s)", (locale, prefix) => {
    renderWithIntl(<Hero />, { locale });

    expect(screen.getByRole("link", { name: MESSAGES[locale].landing.hero.ctaDemo })).toHaveAttribute(
      "href",
      `${prefix}/portfolio/demo`,
    );
  });
});
