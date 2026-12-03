import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/shared/api/client";
import { renderWithIntl } from "@/test/render";

import VerifyClient from "./VerifyClient";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
const apiFetch = vi.hoisted(() => vi.fn());
const apiJson = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useSearchParams: () => search.params }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/shared/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api/client")>()),
  apiFetch,
  apiJson,
}));

/** Answers the two page-load reads: the link preview and the current session (`null` = none). */
function mockReads(linkEmail: string | null, currentEmail: string | null): void {
  apiJson.mockImplementation((path: string) => {
    if (path === "/api/auth/link") {
      return linkEmail ? Promise.resolve({ email: linkEmail }) : Promise.reject(new ApiError(401));
    }
    return currentEmail ? Promise.resolve({ id: "u1", email: currentEmail }) : Promise.reject(new ApiError(401));
  });
}

describe("VerifyClient", () => {
  beforeEach(() => {
    router.replace.mockClear();
    router.refresh.mockClear();
    apiFetch.mockReset();
    apiJson.mockReset();
    search.params = new URLSearchParams({ token: "t".repeat(43) });
    window.localStorage.clear();
    window.history.replaceState(null, "", "/auth/verify?token=" + "t".repeat(43));
  });

  it("removes the token from the address bar before calling the API, and still redeems it", async () => {
    let searchWhenCalled: string | undefined;
    apiJson.mockImplementation((path: string) => {
      searchWhenCalled ??= window.location.search;
      return path === "/api/auth/link"
        ? Promise.resolve({ email: "ana@example.com" })
        : Promise.reject(new ApiError(401));
    });
    renderWithIntl(<VerifyClient />);

    expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
    expect(searchWhenCalled).toBe("");
    expect(window.location.pathname).toBe("/auth/verify");
    expect(window.location.search).toBe("");

    apiFetch.mockResolvedValue(new Response(JSON.stringify({ id: "u1", email: "ana@example.com" })));
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(apiFetch).toHaveBeenCalledWith("/api/auth/verify", { method: "POST", body: { token: "t".repeat(43) } });
  });

  it("does not redeem the link on load: it shows the account and waits for a click", async () => {
    mockReads("ana@example.com", null);
    renderWithIntl(<VerifyClient />);

    expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    apiFetch.mockResolvedValue(new Response(JSON.stringify({ id: "u1", email: "ana@example.com" })));
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(apiFetch).toHaveBeenCalledWith("/api/auth/verify", { method: "POST", body: { token: "t".repeat(43) } });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/portfolio"));
  });

  it("warns when the link belongs to a different account than the one signed in", async () => {
    mockReads("attacker@example.com", "victim@example.com");
    renderWithIntl(<VerifyClient />);

    expect(await screen.findByRole("note")).toHaveTextContent(
      "Ahora mismo tienes la sesión iniciada como victim@example.com. Si continúas, pasarás a la cuenta attacker@example.com.",
    );
  });

  it("shows the error and no button for an invalid or expired link", async () => {
    mockReads(null, null);
    renderWithIntl(<VerifyClient />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Este enlace no es válido o ha caducado.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("shows the error without calling the API when the URL has no token", () => {
    search.params = new URLSearchParams();
    renderWithIntl(<VerifyClient />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(apiJson).not.toHaveBeenCalled();
  });

  it("renders in English", async () => {
    mockReads("ana@example.com", null);
    renderWithIntl(<VerifyClient />, { locale: "en" });

    expect(await screen.findByRole("button", { name: "Continue" })).toBeInTheDocument();
  });
});
