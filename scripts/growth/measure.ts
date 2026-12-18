// What the growth guards measure: ESLint's size and complexity rules, knip's unused exports, jscpd's
// copied code, the lines of the docs pages, what npm would pack and the container image's size. Each function takes its limits
// from scripts/growth.ts, the one place for them, so the tests can measure with small ones.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";
import { addSorted, type Counts } from "./ratchet.ts";

export interface CodeLimits {
  fileLines: number;
  functionLines: number;
  complexity: number;
}

type CodeMetric = keyof CodeLimits;

/** A path below `base` with forward slashes, as the baseline names files on every system. */
const posix = (base: string, path: string) => relative(base, path).split(sep).join("/");

const MESSAGES: Record<string, { metric: CodeMetric; pattern: RegExp }> = {
  "max-lines": { metric: "fileLines", pattern: /^()File has too many lines \((\d+)\)\./ },
  "max-lines-per-function": {
    metric: "functionLines",
    pattern: /^(.+) has too many lines \((\d+)\)\./,
  },
  complexity: { metric: "complexity", pattern: /^(.+) has a complexity of (\d+)\./ },
};

/**
 * The metric, the function's name ("Arrow function 'onClick'", empty for a file) and the number of
 * an ESLint message. Throws on any other wording: a guard that reads nothing must not report nothing.
 */
export function parseCodeMessage(
  message: Pick<ESLint.LintResult["messages"][number], "ruleId" | "message">,
) {
  const known = message.ruleId === null ? undefined : MESSAGES[message.ruleId];
  const match = known?.pattern.exec(message.message);
  if (!known || !match) {
    throw new Error(
      `growth: unexpected ESLint message (${String(message.ruleId)}): ${message.message}`,
    );
  }
  return { metric: known.metric, name: match[1] ?? "", value: Number(match[2]) };
}

/**
 * The files and functions over `limits`, as "<file>" or "<file> <function>" -> numbers per metric.
 * Blank lines and comments do not count: the comments that say why should cost nothing. The guard
 * runs ESLint with only its three rules and no configuration file, and an eslint-disable comment
 * does not hide a file or function from it.
 */
export async function measureCode(cwd: string, patterns: string[], limits: CodeLimits) {
  const lines = { skipBlankLines: true, skipComments: true };
  const rules: Linter.RulesRecord = {
    "max-lines": ["error", { max: limits.fileLines, ...lines }],
    "max-lines-per-function": ["error", { max: limits.functionLines, ...lines }],
    complexity: ["error", { max: limits.complexity }],
  };
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    allowInlineConfig: false,
    errorOnUnmatchedPattern: false,
    overrideConfig: { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser }, rules },
  });
  const results = await eslint.lintFiles(patterns);
  if (results.length === 0) throw new Error(`growth: no files match ${patterns.join(" ")}`);
  const found: Record<CodeMetric, Counts> = { fileLines: {}, functionLines: {}, complexity: {} };
  for (const result of results) {
    const file = posix(cwd, result.filePath);
    for (const message of result.messages) {
      if (message.fatal) throw new Error(`growth: ${file}: ${message.message}`);
      const { metric, name, value } = parseCodeMessage(message);
      addSorted(found[metric], name ? `${file} ${name}` : file, value);
    }
  }
  return found;
}

/** The node_modules of this repository, where the tools are, wherever they run. */
const TOOLS = fileURLToPath(new URL("../../node_modules/", import.meta.url));

/** Runs the script of a tool in node_modules, in `cwd`. */
function runTool(cwd: string, script: string, args: string[]) {
  const result = spawnSync(process.execPath, [join(TOOLS, script), ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}

interface KnipItem {
  name: string;
}
interface KnipIssue {
  file: string;
  [type: string]: unknown;
}

/**
 * knip's JSON report as a sorted list of "<file> <type> <name>" lines; an unused file is
 * "<file> files". Throws when the report does not have the shape this reads.
 */
export function parseKnipReport(json: string): string[] {
  const { issues } = JSON.parse(json) as { issues?: unknown };
  if (!Array.isArray(issues)) throw new Error("growth: knip's report has no issues list");
  const lines: string[] = [];
  for (const issue of issues as KnipIssue[]) {
    for (const [type, found] of Object.entries(issue)) {
      // owners comes from CODEOWNERS: who owns the file, no finding
      if (!Array.isArray(found) || type === "owners") continue;
      for (const item of found as (KnipItem | KnipItem[])[]) {
        // a duplicate is the list of the names one value is exported under
        const name = Array.isArray(item) ? item.map((i) => i.name).join("=") : item.name;
        lines.push(type === "files" ? `${issue.file} files` : `${issue.file} ${type} ${name}`);
      }
    }
  }
  return [...new Set(lines)].sort();
}

/**
 * knip's findings with knip.json and `extra` options. knip exits 1 on a finding and, with this
 * option, on a configuration hint, such as an entry that matches no file: a guard that reads
 * nothing must not pass. The JSON report shows no hints, so exit 1 without a finding is one.
 */
function knip(cwd: string, extra: readonly string[]): string[] {
  const options = ["--reporter", "json", "--no-progress", "--treat-config-hints-as-errors"];
  const result = runTool(cwd, "knip/bin/knip.js", [...options, ...extra]);
  const findings = result.status === 0 || result.status === 1 ? parseKnipReport(result.stdout) : [];
  if (result.status === 0 || findings.length > 0) return findings;
  const hint = result.status === 1 ? ": a configuration hint, run npx knip to see it" : "";
  throw new Error(`growth: knip failed (${String(result.status)})${hint}\n${result.stderr}`);
}

/**
 * The unused files and exports knip finds with knip.json, in two runs. The first reads every entry,
 * the tests and the scripts included. The second, knip's production mode, reads only the entries
 * and files marked `!`, so an export of the source that only a test or a script uses counts as
 * unused there, unless its JSDoc marks it `@internal`. It reports every kind of finding but files:
 * a file that only a script reads, such as the token source the generator turns into CSS, is no
 * finding.
 */
export function measureUnused(cwd: string): string[] {
  // without an entry marked "!", production mode reads every entry, the tests too, and finds nothing
  const { entry } = JSON.parse(readFileSync(join(cwd, "knip.json"), "utf8")) as { entry?: unknown };
  if (!Array.isArray(entry) || !entry.some((e) => typeof e === "string" && e.endsWith("!"))) {
    throw new Error(
      'growth: knip.json marks no entry with "!", so the production run reads the tests',
    );
  }
  const production = knip(cwd, ["--production", "--exclude", "files"]);
  return [...new Set([...knip(cwd, []), ...production])].sort();
}

/**
 * The clones jscpd finds with .jscpd.json, as its console report; empty when there are none. A
 * scan of no files fails (--fail-on-empty), so a path that matches nothing does not pass.
 */
export function measureDuplication(cwd: string): string[] {
  const result = runTool(cwd, "jscpd/run-jscpd.js", [
    "--no-colors",
    "--no-tips",
    "--fail-on-empty",
  ]);
  if (result.status === 0) return [];
  if (result.status === 1 && /^Found [1-9]\d* clones?\./m.test(result.stdout))
    return [result.stdout.trim()];
  throw new Error(
    `growth: jscpd failed (${String(result.status)}):\n${result.stderr || result.stdout}`,
  );
}

/**
 * The lines of every docs page: the Markdown files in docs/ and in the root, except the root files
 * in `skip`. Keys are paths from `cwd`, such as "docs/concepts/index.md" and "README.md".
 */
export function docsPages(cwd: string, skip: ReadonlySet<string>): Record<string, number> {
  const files = [
    ...readdirSync(cwd).filter((name) => name.endsWith(".md") && !skip.has(name)),
    ...readdirSync(join(cwd, "docs"), { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".md"))
      .map((path) => `docs/${path.split(sep).join("/")}`),
  ];
  const pages: Record<string, number> = {};
  for (const file of files) {
    const text = readFileSync(join(cwd, file), "utf8");
    pages[file] = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  }
  return pages;
}

/**
 * The kind of a docs page, by its folder: "." for a page in the root, "docs" for one directly in
 * docs/, else "docs/<folder>". The pages of a folder below that count as their folder's.
 */
export function docsKind(page: string): string {
  const parts = page.split("/");
  if (parts.length === 1) return ".";
  return parts.length === 2 ? "docs" : `docs/${parts[1] ?? ""}`;
}

/**
 * The docs pages over the limit of their kind. Throws for a kind without a limit, so a new kind
 * of page gets one when it comes.
 */
export function measureDocs(
  pages: Record<string, number>,
  limits: Readonly<Record<string, number>>,
): Counts {
  const over: Counts = {};
  for (const [page, lines] of Object.entries(pages)) {
    const kind = docsKind(page);
    const limit = limits[kind];
    if (limit === undefined) {
      throw new Error(
        `growth: ${kind}/ has no line limit: add one to DOCS_LIMITS in scripts/growth.ts`,
      );
    }
    if (lines > limit) over[page] = [lines];
  }
  return over;
}

interface PackReport {
  unpackedSize: number;
  files: { path: string; size: number }[];
}

/**
 * npm's `pack --json` report of the one package. npm 11 writes a list, npm 12 an object keyed by
 * the package's name; any other shape throws, so the guard never measures nothing.
 */
export function parsePackReport(json: string): PackReport {
  const parsed = JSON.parse(json) as unknown;
  const reports = Array.isArray(parsed) ? parsed : Object.values(parsed as object);
  const [report] = reports as Partial<PackReport>[];
  if (
    reports.length !== 1 ||
    typeof report?.unpackedSize !== "number" ||
    !Array.isArray(report.files)
  ) {
    throw new Error("growth: npm pack --json did not report one package with its size and files");
  }
  return report as PackReport;
}

/** What `npm pack` would put into the package, without writing it. */
export function measurePackage(cwd: string): PackReport {
  const result = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd,
    encoding: "utf8",
    // npm is a script on Windows, which only a shell starts
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`growth: npm pack failed:\n${result.stderr}`);
  return parsePackReport(result.stdout);
}

/**
 * The size of a local container image in bytes: its files, as `du` counts them inside it. Docker's
 * own numbers depend on its image store: `docker image inspect` and `docker image save` give the
 * packed layers under the containerd store and the unpacked ones under the older store, so the
 * same image measured 377 and 1120 MiB on two runners. As root, since the image's user cannot read
 * every folder.
 */
export function measureImage(tag: string): number {
  const result = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--pull",
      "never",
      "--network",
      "none",
      "--user",
      "0",
      "--entrypoint",
      "du",
      tag,
      "-sxb",
      "/",
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw new Error(`growth: Docker did not run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `growth: could not measure the image ${tag}, or it is not built:\n${result.stderr}`,
    );
  }
  const bytes = Number(/^(\d+)\s/.exec(result.stdout)?.[1]);
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new Error(`growth: du reported ${result.stdout.trim()} in ${tag}`);
  }
  return bytes;
}
