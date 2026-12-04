import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

import Footer from "./Footer";

/**
 * The footer is on every page: it is where the site says it is not financial, tax or investment
 * advice (a legal requirement of the product) and links the privacy policy, in both languages.
 */
describe("Footer", () => {
  it.each([
    ["es", es, "/legal/privacidad"],
    ["en", en, "/en/legal/privacidad"],
  ] as const)("in %s shows the not-advice notice and links the privacy policy", (locale, messages, href) => {
    renderWithIntl(<Footer showDonations={false} />, { locale });

    expect(screen.getByText(messages.footer.disclaimer)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: messages.footer.privacy })).toHaveAttribute("href", href);
  });

  it("the notice says it is not advice in each language", () => {
    expect(es.footer.disclaimer).toMatch(/no constituye asesoramiento/);
    expect(en.footer.disclaimer).toMatch(/not .*advice/i);
  });
});
