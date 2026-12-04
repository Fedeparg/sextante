import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { START_HERE_SLUGS } from "./start-here";

const WIKI_DIR = path.join(process.cwd(), "content", "wiki");

describe("START_HERE_SLUGS", () => {
  it("is a short path without repeats", () => {
    expect(START_HERE_SLUGS.length).toBeGreaterThanOrEqual(3);
    expect(START_HERE_SLUGS.length).toBeLessThanOrEqual(7);
    expect(new Set(START_HERE_SLUGS).size).toBe(START_HERE_SLUGS.length);
  });

  it.each(["es", "en"])("points at articles that exist in %s", (locale) => {
    for (const slug of START_HERE_SLUGS) {
      expect({ slug, exists: existsSync(path.join(WIKI_DIR, `${slug}.${locale}.md`)) }).toEqual({ slug, exists: true });
    }
  });
});
