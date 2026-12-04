import { describe, expect, it } from "vitest";

import robots from "./robots";

describe("robots", () => {
  const { rules } = robots();
  const rule = Array.isArray(rules) ? rules[0] : rules;
  const list = (value: string | string[] | undefined) => (value === undefined ? [] : [value].flat());

  it("keeps the private portfolio, login and OAuth pages out of crawlers in both locales", () => {
    const disallow = list(rule?.disallow);
    for (const path of ["/portfolio", "/entrar", "/oauth", "/en/portfolio", "/en/entrar", "/en/oauth"]) {
      expect(disallow).toContain(path);
    }
  });

  it("lets crawlers into the public portfolio demo, which the longer Allow rule exempts", () => {
    const allow = list(rule?.allow);
    expect(allow).toContain("/portfolio/demo");
    expect(allow).toContain("/en/portfolio/demo");
  });
});
