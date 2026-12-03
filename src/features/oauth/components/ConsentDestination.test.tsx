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
  });

  it("keeps the warning when the destination is unknown", () => {
    renderWithIntl(<ConsentDestination destinations={[]} />, { locale: "en" });

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Sextante has not verified this application");
  });
});
