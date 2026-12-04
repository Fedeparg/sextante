import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import es from "../../../../../messages/es.json";
import ConsentPage from "./page";

const serverApiFetch = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() => vi.fn());

vi.mock("@/shared/api/api.server", () => ({ serverApiFetch }));
vi.mock("@/shared/api/session", () => ({ getSessionUser: () => Promise.resolve({ id: "u1", email: "a@x.test" }) }));
vi.mock("@/i18n/navigation", () => ({ redirect }));
// The server-side providers are swapped for the test's client provider (`renderWithIntl`).
vi.mock("@/i18n/RouteMessages", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: (namespace: string) => {
    const messages = namespace
      .split(".")
      .reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, es);
    return Promise.resolve((key: string, values?: Record<string, string>) =>
      String(messages[key]).replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? ""),
    );
  },
}));

async function renderPage(searchParams: Record<string, string>) {
  const page = await ConsentPage({
    params: Promise.resolve({ locale: "es" }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderWithIntl(page);
}

describe("ConsentPage (wiring)", () => {
  beforeEach(() => {
    serverApiFetch.mockReset();
  });

  it("shows every registered destination of the client, whatever redirect_uri the request names", async () => {
    serverApiFetch.mockResolvedValue({
      clientName: "Claude",
      redirectUris: ["https://claude.ai/cb", "https://evil.example/cb"],
    });

    await renderPage({
      client_id: "client-1",
      scope: "portfolio:read",
      authorize_params: new URLSearchParams({ client_id: "client-1", redirect_uri: "https://claude.ai/cb" }).toString(),
    });

    expect(serverApiFetch).toHaveBeenCalledWith("/api/oauth/consent/client/client-1");
    expect(screen.getByText("Claude quiere acceder a tu cartera de Sextante.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(
      expect.arrayContaining(["claude.ai", "evil.example"]),
    );
    expect(screen.getByText(/varios destinos/)).toBeInTheDocument();
  });

  it("keeps the unverified notice when the client lookup fails", async () => {
    serverApiFetch.mockResolvedValue(null);

    await renderPage({ client_id: "client-1", scope: "portfolio:read", authorize_params: "client_id=client-1" });

    expect(screen.getByText(/Sextante no ha verificado esta aplicación/)).toBeInTheDocument();
    expect(screen.queryByText("evil.example")).not.toBeInTheDocument();
  });
});
