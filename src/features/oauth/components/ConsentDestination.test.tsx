import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import ConsentDestination from "./ConsentDestination";

describe("ConsentDestination", () => {
  it("lists where the access goes and always warns that the app is unverified", () => {
    renderWithIntl(<ConsentDestination destinations={["evil.example"]} />);

    expect(screen.getByText("Si lo permites, el acceso se enviará a:")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("evil.example");
    expect(screen.getByRole("note")).toHaveTextContent("Sextante no ha verificado esta aplicación");
    expect(screen.queryByText(/varios destinos/)).not.toBeInTheDocument();
  });

  it("lists every destination and warns when there is more than one", () => {
    renderWithIntl(<ConsentDestination destinations={["claude.ai", "evil.example"]} />);

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["claude.ai", "evil.example"]);
    expect(screen.getByText(/Esta aplicación tiene registrados varios destinos/)).toBeInTheDocument();
  });

  it("keeps the warning when the destination is unknown", () => {
    renderWithIntl(<ConsentDestination destinations={[]} />, { locale: "en" });

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Sextante has not verified this application");
  });
});
