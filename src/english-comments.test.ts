// Code comments are written in English. Spanish is allowed only in product text (`messages/`,
// `content/`) and in quoted or parenthesised legal terms ("savings base (base del ahorro)").
// The check is a heuristic: after removing quotes and parentheses, a comment that still holds
// three or more distinct Spanish function words is flagged.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SOURCE_GLOBS = [
  "*.ts",
  "*.mjs",
  "src/**/*.ts",
  "src/**/*.tsx",
  "packages/*/src/**/*.ts",
  "apps/*/src/**/*.ts",
  "apps/*/test/**/*.ts",
  "apps/*/*.mjs",
  "scripts/**/*.ts",
  "scripts/**/*.mjs",
];

/** Words that are common in Spanish prose and do not occur as English words. */
const SPANISH_MARKERS = new Set([
  "que",
  "para",
  "los",
  "las",
  "del",
  "con",
  "una",
  "por",
  "pero",
  "cuando",
  "porque",
  "también",
  "más",
  "así",
  "según",
  "hasta",
  "aquí",
  "hay",
  "sin",
  "desde",
  "sobre",
  "esta",
  "este",
  "añade",
]);
const MIN_MARKERS = 3;

const QUOTED_OR_PARENTHESISED = /"[^"\n]*"|`[^`\n]*`|“[^”]*”|«[^»]*»|\([^)]*\)/g;

/** Real comments only: TypeScript's scanner skips `//` inside strings, templates and regexes. */
function comments(source: string): string[] {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, source);
  const found: string[] = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) {
      found.push(scanner.getTokenText());
    }
  }
  return found;
}

/** Returns the comments in `source` that read as Spanish prose. */
function spanishComments(source: string): string[] {
  return comments(source).filter((comment) => {
    const words =
      comment
        .replace(QUOTED_OR_PARENTHESISED, " ")
        .toLowerCase()
        .match(/\p{L}+/gu) ?? [];
    return new Set(words.filter((word) => SPANISH_MARKERS.has(word))).size >= MIN_MARKERS;
  });
}

function trackedSources(): string[] {
  const output = execFileSync("git", ["ls-files", "--", ...SOURCE_GLOBS], { cwd: ROOT, encoding: "utf8" });
  return output.split("\n").filter(Boolean);
}

describe("spanishComments", () => {
  it("flags Spanish prose and ignores glossed legal terms", () => {
    expect(spanishComments("// Calcula la cuota para que el usuario vea más detalle")).toHaveLength(1);
    expect(spanishComments('// Savings base (base del ahorro para los que tributan), see "Ley del IRPF"')).toEqual([]);
    expect(spanishComments("/** Gross tax liability (cuota íntegra) under the savings scale. */")).toEqual([]);
    expect(spanishComments('const s = "// Calcula la cuota para que el usuario vea más detalle";')).toEqual([]);
  });
});

describe("source comments", () => {
  it("are written in English", () => {
    const offenders = trackedSources().flatMap((file) =>
      spanishComments(readFileSync(path.join(ROOT, file), "utf8")).map(
        (comment) => `${file}: ${comment.slice(0, 100).replace(/\s+/g, " ")}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
