// The Content-Security-Policy is an allowlist of this origin only: no third-party scripts, fonts,
// frames or analytics. A nonce-based CSP is not an option (it would force per-request rendering and
// break the static/ISR pages), so the only safe way to keep XSS contained is to allow no hosts.

import { afterEach, describe, expect, it, vi } from "vitest";

/** Source expressions that never name a host. */
const ALLOWED_SOURCES = new Set(["'self'", "'none'", "'unsafe-inline'", "'unsafe-eval'", "data:", "ws:"]);

async function cspFor(nodeEnv: string): Promise<Map<string, string[]>> {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  const { default: config } = await import("../next.config");
  const rules = (await config.headers?.()) ?? [];
  const value = rules.flatMap((rule) => rule.headers).find((header) => header.key === "Content-Security-Policy")?.value;
  if (value === undefined) throw new Error("next.config.ts sends no Content-Security-Policy header");
  return new Map(
    value.split(";").map((directive) => {
      const [name = "", ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe("Content-Security-Policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["production", "development"])("allows no third-party host (%s)", async (nodeEnv) => {
    const csp = await cspFor(nodeEnv);
    for (const [directive, sources] of csp) {
      for (const source of sources) {
        expect(ALLOWED_SOURCES.has(source), `${directive} allows "${source}"`).toBe(true);
      }
    }
  });

  it("falls back to 'self' and forbids plugins", async () => {
    const csp = await cspFor("production");
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
  });

  it("allows 'unsafe-eval' and websockets only in development", async () => {
    const production = await cspFor("production");
    expect(production.get("script-src")).not.toContain("'unsafe-eval'");
    expect(production.get("connect-src")).not.toContain("ws:");
  });
});
