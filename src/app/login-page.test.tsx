import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../messages/en.json";
import es from "../../messages/es.json";

// The page's server-only pieces are replaced: the message provider (an async server component)
// passes its children through, and the form is irrelevant here.
vi.mock("@/i18n/RouteMessages", () => ({ default: ({ children }: { children: ReactElement }) => children }));
vi.mock("@/features/auth/components/LoginForm", () => ({ default: () => null }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: () => Promise.resolve((key: string) => key),
}));

const MESSAGES = { es, en } as const;

describe("the login page", () => {
  it.each([
    ["es", ""],
    ["en", "/en"],
  ] as const)("offers the public portfolio demo to visitors without an account (%s)", async (locale, prefix) => {
    const { default: LoginPage } = await import("@/app/[locale]/entrar/page");
    renderWithIntl((await LoginPage({ params: Promise.resolve({ locale }) })) as ReactElement, { locale });

    expect(screen.getByRole("link", { name: MESSAGES[locale].auth.login.demoLink })).toHaveAttribute(
      "href",
      `${prefix}/portfolio/demo`,
    );
  });
});
