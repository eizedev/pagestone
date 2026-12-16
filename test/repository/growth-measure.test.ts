// What the growth guards of scripts/growth.ts read: ESLint's messages with the installed ESLint,
// knip's and npm's reports, jscpd on real files and the docs pages by kind. Each case measures with
// small limits in a folder of its own. CI runs the guards on the repository (npm run growth).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { DOCS_LIMITS, NOT_DOCS } from "../../scripts/growth.ts";
import {
  docsKind,
  docsPages,
  measureCode,
  measureDocs,
  measureDuplication,
  measurePackage,
  measureUnused,
  parseCodeMessage,
  parseKnipReport,
  parsePackReport,
} from "../../scripts/growth/measure.ts";

/** A temporary folder with `files` (path -> text), removed after the test. */
function folder(t: TestContext, files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-growth-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const branches = (n: number) =>
  Array.from({ length: n }, (_, i) => `  if (x > ${String(i)}) x -= 1;`).join("\n");

test("the code guard reads each file, function and complexity over its limit", async (t) => {
  const dir = folder(t, {
    "src/a.ts": [
      "// eslint-disable-next-line max-lines-per-function, complexity -- does not hide it",
      `export function long(x: number) {\n${branches(4)}\n  return x;\n}`,
      "export const small = (x: number) => x + 1;",
      "",
      "// comments and blank lines do not count",
    ].join("\n"),
    "src/b.ts": "export const b = 1;\n",
  });
  const found = await measureCode(dir, ["src/**/*.ts"], {
    fileLines: 6,
    functionLines: 5,
    complexity: 4,
  });
  // the head, four branches, the return and the closing brace; then the arrow function's line
  assert.deepEqual(found.fileLines, { "src/a.ts": [8] });
  assert.deepEqual(found.functionLines, { "src/a.ts Function 'long'": [7] });
  assert.deepEqual(found.complexity, { "src/a.ts Function 'long'": [5] });
});

test("a code guard that finds no files fails instead of passing", async (t) => {
  const dir = folder(t, { "README.md": "# x\n" });
  await assert.rejects(
    measureCode(dir, ["src/**/*.ts"], { fileLines: 1, functionLines: 1, complexity: 1 }),
    /no files match/,
  );
});

test("an ESLint message in other words fails instead of counting nothing", () => {
  assert.deepEqual(
    parseCodeMessage({
      ruleId: "complexity",
      message: "Method 'x' has a complexity of 30. Max 20.",
    }),
    { metric: "complexity", name: "Method 'x'", value: 30 },
  );
  assert.throws(
    () => parseCodeMessage({ ruleId: "complexity", message: "Method 'x' is too complex (30)." }),
    /unexpected ESLint message/,
  );
  assert.throws(
    () => parseCodeMessage({ ruleId: "no-undef", message: "'x' is not defined." }),
    /unexpected ESLint message/,
  );
});

test("knip's report becomes one line per finding", () => {
  const report = {
    issues: [
      {
        file: "src/a.ts",
        owners: [{ name: "@someone" }],
        exports: [{ name: "x", line: 1, col: 1, pos: 0 }],
        types: [{ name: "T", line: 2, col: 1, pos: 9 }],
        duplicates: [[{ name: "a" }, { name: "b" }]],
        files: [],
      },
      { file: "src/old.ts", files: [{ name: "src/old.ts" }] },
    ],
  };
  assert.deepEqual(parseKnipReport(JSON.stringify(report)), [
    "src/a.ts duplicates a=b",
    "src/a.ts exports x",
    "src/a.ts types T",
    "src/old.ts files",
  ]);
  assert.throws(() => parseKnipReport("{}"), /no issues list/);
});

test("knip finds an unused export, and an entry that matches nothing fails", (t) => {
  const files = {
    "package.json": JSON.stringify({ name: "probe", version: "1.0.0", type: "module" }),
    "knip.json": JSON.stringify({ entry: ["src/index.ts!"], project: ["src/**/*.ts!"] }),
    "src/index.ts": 'import { a } from "./a.ts";\nconsole.log(a);\n',
    "src/a.ts": "export const a = 1;\nexport const unused = 2;\n",
  };
  assert.deepEqual(measureUnused(folder(t, files)), ["src/a.ts exports unused"]);
  const nothing = JSON.stringify({ entry: ["lib/*.ts!"], project: ["lib/**/*.ts!"] });
  assert.throws(() => measureUnused(folder(t, { ...files, "knip.json": nothing })), /knip failed/);
});

test("knip reports an export of the source that only a test uses, unless marked @internal", (t) => {
  const files = {
    "package.json": JSON.stringify({ name: "probe", version: "1.0.0", type: "module" }),
    "knip.json": JSON.stringify({
      entry: ["src/index.ts!", "test/*.test.ts", "scripts/*.ts"],
      project: ["src/**/*.ts!", "test/**/*.ts", "scripts/**/*.ts"],
    }),
    "src/index.ts": 'import { a } from "./a.ts";\nconsole.log(a);\n',
    "src/a.ts": [
      "export const a = 1;",
      "export const seam = 2;",
      "/** @internal */",
      "export const marked = 3;",
      "export const generated = 4;",
    ].join("\n"),
    "src/source.ts": 'import { generated } from "./a.ts";\nexport const design = generated;\n',
    "test/a.test.ts": 'import { seam, marked } from "../src/a.ts";\nconsole.log(seam, marked);\n',
    "scripts/write.ts": 'import { design } from "../src/source.ts";\nconsole.log(design);\n',
  };
  assert.deepEqual(measureUnused(folder(t, files)), [
    "src/a.ts exports generated",
    "src/a.ts exports seam",
  ]);
  // without the marks the production run would read the tests and find nothing
  const unmarked = files["knip.json"].replaceAll("!", "");
  assert.throws(() => measureUnused(folder(t, { ...files, "knip.json": unmarked })), /knip\.json/);
});

test("npm pack reports the files of the package and their size", (t) => {
  const dir = folder(t, {
    "package.json": JSON.stringify({ name: "probe", version: "1.0.0", files: ["src/"] }),
    "src/a.ts": "x".repeat(2000),
    "test/a.test.ts": "left out",
  });
  const { unpackedSize, files } = measurePackage(dir);
  assert.deepEqual(files.map((f) => f.path).sort(), ["package.json", "src/a.ts"]);
  assert.ok(unpackedSize > 2000);
});

test("jscpd finds a copy and passes without one", (t) => {
  const code = `export function f(x: number) {\n${branches(8)}\n  return x * 2;\n}\n`;
  const config = JSON.stringify({ path: ["src"], format: ["typescript"], exitCode: 1 });
  const copied = folder(t, {
    ".jscpd.json": config,
    "src/a.ts": code,
    "src/b.ts": code.replace("f(", "g("),
  });
  const [report, ...rest] = measureDuplication(copied);
  assert.match(report ?? "", /Found 1 clones?\./);
  assert.deepEqual(rest, []);
  assert.deepEqual(measureDuplication(folder(t, { ".jscpd.json": config, "src/a.ts": code })), []);
  // a path with no TypeScript in it is a guard that reads nothing
  const empty = folder(t, { ".jscpd.json": config, "src/README.md": "# x\n" });
  assert.throws(() => measureDuplication(empty), /jscpd failed/);
});

test("a docs page counts against the limit of its folder", (t) => {
  const page = (lines: number) => "line\n".repeat(lines);
  const dir = folder(t, {
    "README.md": page(4),
    "CHANGELOG.md": page(100),
    "docs/index.md": page(3),
    "docs/reference/cli.md": page(9),
    "docs/reference/deep/x.md": page(2),
  });
  const pages = docsPages(dir, new Set(["CHANGELOG.md"]));
  assert.deepEqual(pages, {
    "README.md": 4,
    "docs/index.md": 3,
    "docs/reference/cli.md": 9,
    "docs/reference/deep/x.md": 2,
  });
  assert.deepEqual(measureDocs(pages, { ".": 3, docs: 3, "docs/reference": 8 }), {
    "README.md": [4],
    "docs/reference/cli.md": [9],
  });
  assert.throws(() => measureDocs({ "docs/new/a.md": 1 }, DOCS_LIMITS), /docs\/new\/ has no/);
});

test("every kind of docs page in the repository has a limit", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  for (const page of Object.keys(docsPages(root, NOT_DOCS))) {
    assert.ok(docsKind(page) in DOCS_LIMITS, page);
  }
});

test("npm's pack report is read in the shape of npm 11 and of npm 12", () => {
  const report = { unpackedSize: 2048, files: [{ path: "src/a.ts", size: 2048 }] };
  assert.deepEqual(parsePackReport(JSON.stringify([report])), report);
  assert.deepEqual(parsePackReport(JSON.stringify({ pagestone: report })), report);
  assert.throws(() => parsePackReport("[]"), /did not report one package/);
  assert.throws(() => parsePackReport(JSON.stringify([{ size: 1 }])), /did not report/);
});
