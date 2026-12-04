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

/**
 * Real comments only. A regex or a bare scanner cannot tell `//` inside a string, template or regex
 * literal from a comment, so this parses the file and reads the comment ranges around every node.
 */
function comments(source: string, fileName: string): string[] {
  const kind = fileName.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : fileName.endsWith(".ts")
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, kind);
  const byPosition = new Map<number, string>();
  const visit = (node: ts.Node): void => {
    const ranges = [
      ...(ts.getLeadingCommentRanges(source, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(source, node.end) ?? []),
    ];
    for (const range of ranges) byPosition.set(range.pos, source.slice(range.pos, range.end));
    node.getChildren(file).forEach(visit);
  };
  visit(file);
  return [...byPosition.values()];
}

/** Returns the comments in `source` that read as Spanish prose. */
function spanishComments(source: string, fileName = "fixture.ts"): string[] {
  return comments(source, fileName).filter((comment) => {
    const words =
      comment
        .replace(QUOTED_OR_PARENTHESISED, " ")
        .toLowerCase()
        .match(/\p{L}+/gu) ?? [];
    return new Set(words.filter((word) => SPANISH_MARKERS.has(word))).size >= MIN_MARKERS;
  });
}

function trackedSources(): string[] {
  // `:(glob)` makes `**/` match zero directories too (plain pathspecs skip `src/x.ts`).
  const pathspecs = SOURCE_GLOBS.map((glob) => `:(glob)${glob}`);
  const output = execFileSync("git", ["ls-files", "--", ...pathspecs], { cwd: ROOT, encoding: "utf8" });
  return output.split("\n").filter(Boolean);
}

describe("spanishComments", () => {
  it("flags Spanish prose and ignores glossed legal terms", () => {
    expect(spanishComments("// Calcula la cuota para que el usuario vea más detalle")).toHaveLength(1);
    expect(spanishComments('// Savings base (base del ahorro para los que tributan), see "Ley del IRPF"')).toEqual([]);
    expect(spanishComments("/** Gross tax liability (cuota íntegra) under the savings scale. */")).toEqual([]);
    expect(spanishComments('const s = "// Calcula la cuota para que el usuario vea más detalle";')).toEqual([]);
  });

  it("keeps finding comments after template and regex literals", () => {
    const source = [
      "const a = `${1}/${2}`;",
      "const b = /\\/\\/[^\\n]*/g;",
      "export const c = 3;",
      "// Esto calcula la cuota para que el usuario vea más detalle",
    ].join("\n");
    expect(spanishComments(source)).toHaveLength(1);
  });
});

describe("source comments", () => {
  it("are written in English", () => {
    const offenders = trackedSources().flatMap((file) =>
      spanishComments(readFileSync(path.join(ROOT, file), "utf8"), file).map(
        (comment) => `${file}: ${comment.slice(0, 100).replace(/\s+/g, " ")}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
