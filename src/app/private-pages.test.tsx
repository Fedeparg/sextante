import { SESSION_COOKIE } from "@sextante/core/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A `.tsx` test on purpose: it runs in the DOM project, whose Vitest config processes `next-intl`
// (the pages import `@/i18n/navigation`, which Node ESM cannot resolve on its own).

// `server-only` throws outside a React server; in the test it is enough to stub it out.
vi.mock("server-only", () => ({}));

/** Session cookie the mocked `cookies()` returns; `undefined` = anonymous visitor. */
let sessionCookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === SESSION_COOKIE && sessionCookie ? { value: sessionCookie } : undefined),
    }),
}));

// The pages call these before the guard; their output is irrelevant here.
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: () => Promise.resolve((key: string) => key),
}));

/**
 * Next's `redirect` aborts the render by throwing; the mock throws too, with the target in the
 * message, so a test can read where the visitor was sent and prove nothing after it ran.
 */
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  sessionCookie = undefined;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * The guard only protects what calls it: each private route is rendered as an anonymous visitor
 * and must redirect before producing any markup or fetching portfolio data.
 */
describe("private pages redirect an anonymous visitor to the login", () => {
  const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

  it.each([
    ["the portfolio tabs", async () => (await import("@/app/[locale]/portfolio/(tabs)/layout")).default],
    ["the Trade Republic import", async () => (await import("@/app/[locale]/portfolio/importar/page")).default],
    ["my account", async () => (await import("@/app/[locale]/portfolio/cuenta/page")).default],
  ])("%s", async (_name, load) => {
    const Page = (await load()) as (props: ReturnType<typeof params> & { children?: null }) => Promise<unknown>;

    await expect(Page({ ...params("es"), children: null })).rejects.toThrow("REDIRECT:/entrar");
    await expect(Page({ ...params("en"), children: null })).rejects.toThrow("REDIRECT:/en/entrar");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the OAuth consent screen keeps the consent URL as returnTo so the flow resumes after login", async () => {
    const { default: ConsentPage } = await import("@/app/[locale]/oauth/consent/page");

    const render = ConsentPage({
      params: Promise.resolve({ locale: "es" }),
      searchParams: Promise.resolve({ client_id: "c1", scope: "portfolio:read", authorize_params: "a=1&b=2" }),
    });

    const error = await render.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    const target = new URL((error as Error).message.replace(/^REDIRECT:/, ""), "https://sextante.test");
    expect(target.pathname).toBe("/entrar");
    const returnTo = new URL(target.searchParams.get("returnTo") ?? "", "https://sextante.test");
    expect(returnTo.pathname).toBe("/oauth/consent");
    expect(Object.fromEntries(returnTo.searchParams)).toEqual({
      client_id: "c1",
      scope: "portfolio:read",
      authorize_params: "a=1&b=2",
    });
  });
});
