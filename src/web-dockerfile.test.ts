// The web image copies an explicit allowlist of build inputs instead of the whole repository
// (see docker/web.Dockerfile). A forgotten input does not always break `next build`: an
// optional file or a content directory read through `fs` silently drops out of the image. This
// test makes every tracked root-level entry an explicit decision: either the Dockerfile copies
// it, or it is listed below as something the frontend build does not read.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCKERFILE = "docker/web.Dockerfile";

/** Root-level entries the Next build never reads, so the web image does not copy them. */
const NOT_BUILD_INPUTS = new Set([
  ".dockerignore",
  ".editorconfig",
  ".env.example",
  ".git-blame-ignore-revs",
  ".github",
  ".gitignore",
  ".nvmrc",
  ".prettierignore",
  ".prettierrc.json",
  "LICENSE",
  "README.md",
  "docker",
  "docker-compose.prod.yml",
  "docker-compose.yml",
  "docs",
  "eslint.config.mjs",
  "knip.jsonc",
  "scripts",
  "vitest.config.ts",
]);

/** First path segment of every local source of a `COPY` (sources from other stages excluded). */
function copiedRootEntries(dockerfile: string): Set<string> {
  const entries = new Set<string>();
  for (const line of dockerfile.split("\n")) {
    const match = /^COPY\s+(.+)$/.exec(line.trim());
    if (!match?.[1]) continue;
    const args = match[1].split(/\s+/);
    if (args.some((arg) => arg.startsWith("--from="))) continue;
    const sources = args.filter((arg) => !arg.startsWith("--")).slice(0, -1);
    for (const source of sources) entries.add(source.split("/")[0] ?? source);
  }
  return entries;
}

function trackedRootEntries(): string[] {
  const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n");
  return [...new Set(files.filter(Boolean).map((file) => file.split("/")[0] ?? file))].sort();
}

describe(DOCKERFILE, () => {
  const copied = copiedRootEntries(readFileSync(path.join(ROOT, DOCKERFILE), "utf8"));
  const tracked = trackedRootEntries();

  it("copies every root-level entry the build may read", () => {
    const undecided = tracked.filter((entry) => !copied.has(entry) && !NOT_BUILD_INPUTS.has(entry));
    expect(undecided, `add each to a COPY in ${DOCKERFILE} or to NOT_BUILD_INPUTS`).toEqual([]);
  });

  it("copies every workspace package", () => {
    const packages = execFileSync("git", ["ls-files", "packages"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map((file) => file.split("/")[1]);
    const dockerfile = readFileSync(path.join(ROOT, DOCKERFILE), "utf8");
    for (const name of new Set(packages)) {
      expect(dockerfile, `packages/${name} is not copied`).toMatch(new RegExp(`^COPY packages/${name} `, "m"));
    }
  });

  it("lists as not needed only entries that exist and are not copied", () => {
    const stale = [...NOT_BUILD_INPUTS].filter((entry) => !tracked.includes(entry) || copied.has(entry));
    expect(stale).toEqual([]);
  });
});
