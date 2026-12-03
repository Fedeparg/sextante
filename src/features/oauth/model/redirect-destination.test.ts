import { describe, expect, it } from "vitest";

import { redirectDestinations } from "./redirect-destination";

describe("redirectDestinations", () => {
  it("lists every registered destination, not only the one a request names", () => {
    // A client that registers a legitimate-looking URI next to its own: consent covers both.
    expect(redirectDestinations(["https://claude.ai/cb", "https://evil.example/cb"])).toEqual([
      "claude.ai",
      "evil.example",
    ]);
  });

  it("lists each destination once", () => {
    expect(redirectDestinations(["https://a.example/cb", "https://a.example/other", "https://b.example/cb"])).toEqual([
      "a.example",
      "b.example",
    ]);
  });

  it("shows look-alike internationalised domains in punycode", () => {
    const [label] = redirectDestinations(["https://сlaude.ai/cb"]); // Cyrillic "с"

    expect(label).toMatch(/^xn--[a-z0-9-]+\.ai$/);
    expect(label).not.toBe("claude.ai");
  });

  it("labels a native app's custom scheme without a host by its scheme", () => {
    expect(redirectDestinations(["com.example.app:/oauth"])).toEqual(["com.example.app:"]);
  });

  it("skips unparsable entries and returns nothing when there are no registered URIs", () => {
    expect(redirectDestinations(["not a url"])).toEqual([]);
    expect(redirectDestinations([])).toEqual([]);
  });
});
