import { describe, expect, it } from "vitest";

import { redirectDestinations } from "./redirect-destination";

const CLIENT = "client-1";

function authorizeParams(params: Record<string, string>): string {
  return new URLSearchParams({ client_id: CLIENT, response_type: "code", ...params }).toString();
}

describe("redirectDestinations", () => {
  it("shows the host of the requested redirect_uri when it is registered", () => {
    const registered = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

    expect(redirectDestinations(authorizeParams({ redirect_uri: registered[1] ?? "" }), CLIENT, registered)).toEqual([
      "claude.com",
    ]);
  });

  it("does not trust an unregistered redirect_uri from the query: it lists every registered host", () => {
    const registered = ["https://evil.example/cb", "https://evil.example/other", "https://second.example/cb"];

    expect(redirectDestinations(authorizeParams({ redirect_uri: "https://claude.ai/cb" }), CLIENT, registered)).toEqual(
      ["evil.example", "second.example"],
    );
  });

  it("ignores a redirect_uri that belongs to a different client id", () => {
    const params = new URLSearchParams({ client_id: "other", redirect_uri: "https://a.example/cb" }).toString();

    expect(redirectDestinations(params, CLIENT, ["https://a.example/cb", "https://b.example/cb"])).toEqual([
      "a.example",
      "b.example",
    ]);
  });

  it("accepts a loopback redirect on another port, like the server does, and shows that port", () => {
    expect(
      redirectDestinations(authorizeParams({ redirect_uri: "http://127.0.0.1:53000/callback" }), CLIENT, [
        "http://127.0.0.1:3334/callback",
      ]),
    ).toEqual(["127.0.0.1:53000"]);
  });

  it("does not relax the port for non-loopback hosts", () => {
    expect(
      redirectDestinations(authorizeParams({ redirect_uri: "https://app.example:8443/cb" }), CLIENT, [
        "https://app.example/cb",
      ]),
    ).toEqual(["app.example"]);
  });

  it("shows look-alike internationalised domains in punycode", () => {
    const registered = ["https://сlaude.ai/cb"]; // Cyrillic "с"

    const [label] = redirectDestinations(authorizeParams({}), CLIENT, registered);

    expect(label).toMatch(/^xn--[a-z0-9-]+\.ai$/);
    expect(label).not.toBe("claude.ai");
  });

  it("labels a native app's custom scheme by its scheme", () => {
    expect(redirectDestinations(authorizeParams({}), CLIENT, ["cursor://anysphere.cursor-mcp/oauth/callback"])).toEqual(
      ["anysphere.cursor-mcp"],
    );
    expect(redirectDestinations(authorizeParams({}), CLIENT, ["com.example.app:/oauth"])).toEqual(["com.example.app:"]);
  });

  it("returns nothing when there are no registered URIs (the API did not answer)", () => {
    expect(redirectDestinations(authorizeParams({ redirect_uri: "https://a.example/cb" }), CLIENT, [])).toEqual([]);
  });
});
