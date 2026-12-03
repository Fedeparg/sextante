import { SESSION_COOKIE } from "@sextante/core/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requireSessionUser } from "./session";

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

describe("requireSessionUser (server-side guard of the private pages)", () => {
  it.each([
    ["es", "/entrar"],
    ["en", "/en/entrar"],
  ])("an anonymous visitor in %s is sent to %s without calling the API", async (locale, target) => {
    await expect(requireSessionUser(locale)).rejects.toThrow(`REDIRECT:${target}`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an expired or revoked session (the API answers 401) is sent to the login", async () => {
    sessionCookie = "expired.jwt";
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

    await expect(requireSessionUser("es")).rejects.toThrow("REDIRECT:/entrar");
    // The cookie is forwarded to the API, which is the one that decides.
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ cookie: `${SESSION_COOKIE}=expired.jwt` });
  });

  it("an unreachable API fails closed: the visitor is sent to the login, not shown the page", async () => {
    sessionCookie = "valid.jwt";
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(requireSessionUser("es")).rejects.toThrow("REDIRECT:/entrar");
  });

  it("a valid session returns the user and does not redirect", async () => {
    sessionCookie = "valid.jwt";
    fetchMock.mockResolvedValue(Response.json({ id: "u1", email: "a@example.com" }));

    await expect(requireSessionUser("en")).resolves.toEqual({ id: "u1", email: "a@example.com" });
  });
});
