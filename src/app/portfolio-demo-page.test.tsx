import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import en from "../../messages/en.json";
import es from "../../messages/es.json";

// A `.tsx` test in `src/app` for the same reason as `private-pages.test.tsx`: the page imports
// `@/i18n/navigation`, which only resolves in the DOM project.

vi.mock("server-only", () => ({}));

// The demo must not even look at the session: reading the cookie would make the page private.
const cookies = vi.fn();
vi.mock("next/headers", () => ({ cookies }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: () => Promise.resolve((key: string) => key),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

// Recharts needs layout measurements jsdom does not provide.
vi.mock("@/shared/charts/TimeSeriesChart", () => ({ default: () => null }));
vi.mock("@/shared/charts/BreakdownDonut", () => ({ default: () => null }));

const fetchMock = vi.fn<typeof fetch>(() => Promise.reject(new Error("The demo must not touch the network")));

beforeEach(() => {
  cookies.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const MESSAGES = { es, en } as const;

async function renderPage(locale: keyof typeof MESSAGES) {
  const { default: Page } = await import("@/app/[locale]/portfolio/demo/page");
  const element = (await Page({ params: Promise.resolve({ locale }) })) as ReactElement;
  return renderWithIntl(element, { locale });
}

describe("the public portfolio demo page", () => {
  it.each(["es", "en"] as const)(
    "renders for an anonymous visitor in %s without a session check, a redirect or a fetch",
    async (locale) => {
      await renderPage(locale);

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(MESSAGES[locale].portfolio.demo.title);
      expect(cookies).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["es", ""],
    ["en", "/en"],
  ] as const)("shows the sample-data banner and the calls to action in %s", async (locale, prefix) => {
    await renderPage(locale);
    const demo = MESSAGES[locale].portfolio.demo;

    const banner = screen.getByRole("note", { name: demo.bannerLabel });
    expect(banner).toHaveTextContent(demo.bannerReadOnly);
    expect(screen.getByRole("link", { name: demo.ctaSignUp })).toHaveAttribute("href", `${prefix}/entrar`);
    expect(screen.getByRole("link", { name: demo.ctaGuide })).toHaveAttribute(
      "href",
      `${prefix}/aprende/guia-de-la-cartera`,
    );
  });

  it("is indexable, with its own canonical URL", async () => {
    const { generateMetadata } = await import("@/app/[locale]/portfolio/demo/page");
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });

    expect(metadata.robots).toBeUndefined();
    // Search engines cut the snippet at about 155-160 characters.
    for (const locale of ["es", "en"] as const) {
      expect(MESSAGES[locale].portfolio.demo.metaDescription.length).toBeLessThanOrEqual(160);
    }
    expect(metadata.alternates?.canonical).toBe("/en/portfolio/demo");
  });
});
