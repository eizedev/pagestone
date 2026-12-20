// Growth guards: the code, the docs and the package may not grow by appending. This file holds every
// limit with its reason; scripts/growth/ measures and compares.
//
//   code         lines per file, lines per function and complexity, with ESLint's rules
//   unused       files and exports nobody imports (knip, knip.json), and exports of src/ that
//                only tests or scripts import (knip's production mode, the entries marked "!")
//   duplication  copied code (jscpd, .jscpd.json)
//   docs         lines per docs page, by kind of page
//   package      the size of what npm would pack
//   image        the size of the container image's files, counted with du inside it (only when named)
//
//   node scripts/growth.ts [guard...]                    check (every guard but image without a name)
//   node scripts/growth.ts --update                      lower the baseline to what is measured now
//   node scripts/growth.ts --update --accept-growth      write the baseline even where it grew
//
// code, unused and docs are ratchets on scripts/growth-baseline.json, which started empty: no file
// began as an exception. A check fails when an offender grows or a new one appears. It also fails
// when one shrank or went, until --update lowers the baseline in the same pull request: otherwise
// the room it left could be filled again unseen. --update never raises an entry by itself; raising
// one is --accept-growth, and the pull request says why. A function is known by its file and name,
// so a renamed or moved offender counts as new. A baseline that lacks a key or holds a wrong type
// fails with the file and the key's path.
//
// unused does not report the exports of an entry file: the entries of src/ are the package's
// interface, and a script's exports are what its test imports. Its production run counts every
// kind of finding knip.json includes except files: a file of src/ that only a script reads, such
// as the token source the generator turns into CSS, is not reported, and the exports of such a
// file are not reported either. An export that a test or a script needs on purpose says so with
// `@internal` in its JSDoc (CONTRIBUTING.md).
//
// duplication, package and image have no baseline: any copy of at least jscpd's default size (5 lines,
// 50 tokens) in src/ and scripts/ fails, and the package and the image have a budget here. The
// image guard needs Docker and a built image, which only CI has, so it runs only when named. Tests are left out of
// duplication: they repeat their setup on purpose, so each case reads alone. jscpd 5 is a native
// program, installed as a pinned package per platform. CONTRIBUTING.md says what to do when a
// guard fails, and AGENTS.md how far a pull request may raise a limit on its own.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  docsPages,
  measureCode,
  measureDocs,
  measureDuplication,
  measureImage,
  measurePackage,
  measureUnused,
} from "./growth/measure.ts";
import { buildPackage, CARRIED } from "./build.ts";
import {
  EMPTY_BASELINE,
  compareCounts,
  compareLists,
  formatBaseline,
  merge,
  parseBaseline,
  type Baseline,
  type Comparison,
} from "./growth/ratchet.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const BASELINE = fileURLToPath(new URL("growth-baseline.json", import.meta.url));
const BASELINE_NAME = "scripts/growth-baseline.json";
const UPDATE = "node scripts/growth.ts --update";

/** The code the code guard reads: the source, the scripts and the tests. */
export const CODE_FILES = ["src/**/*.ts", "scripts/**/*.ts", "test/**/*.ts"];

/**
 * The limits of a file and a function, counted without blank lines and comments. They are ESLint's
 * defaults for its rules: a file holds one concept and a function one job (AGENTS.md, "Small
 * units"), and the code starts within them, so they need no room for old outliers.
 */
export const CODE_LIMITS = Object.freeze({ fileLines: 300, functionLines: 50, complexity: 20 });

/**
 * The most lines a docs page of each kind may have, by its folder ("." is the root's Markdown,
 * "docs" a page directly in docs/). A getting-started page is read from top to bottom in one go; a
 * reference page is looked things up in and may be longer; a decision record is one decision on
 * about one page (docs/decisions/0001); a root guide such as AGENTS.md is read whole before work.
 */
export const DOCS_LIMITS = Object.freeze({
  ".": 300,
  docs: 300,
  "docs/getting-started": 300,
  "docs/concepts": 300,
  "docs/reference": 600,
  "docs/decisions": 150,
});

/**
 * Root Markdown that is no docs page: the changelog grows with every release by design, and the
 * Code of Conduct is the Contributor Covenant's text.
 */
export const NOT_DOCS = new Set(["CHANGELOG.md", "CODE_OF_CONDUCT.md"]);

/**
 * The most bytes npm may pack, unpacked, in KiB. The package holds the release build of the source
 * (dist/, built by scripts/build.ts), and the code guards watch the source's growth. The
 * budget catches what should not ship at all: test fixtures, source maps, fonts or a dependency
 * copied in. So it has room for the code to come.
 * It is the measured package plus the open fixes for 0.1.0, rounded up to the next 10 KiB; #43
 * sets the final value before the release.
 */
export const PACKAGE_BUDGET_KIB = 1240;

/**
 * The most the files of dependencies the package carries may take, unpacked, in KiB, counted apart
 * so the package budget keeps watching the package's own files (VENDORED in scripts/build.ts).
 * Mermaid's browser build with its licences takes 5,626 KiB with Mermaid 12.4.1, ECharts' ESM build
 * with its, d3's and zrender's licences 1,110 KiB with ECharts 6.1.0. Past the budget, a raise is a
 * decision.
 */
export const VENDORED_BUDGET_KIB = 7000;

/**
 * The most the container image (docker/Dockerfile) may take, in MiB: its files, as `du` counts
 * them inside the image IMAGE_TAG (measureImage says why not Docker's own numbers). Most of it is
 * the base image, the print browser and the dependencies; the budget catches a build tool, a cache
 * or a second browser that should not be in it. Measured on CI after the package carried ECharts'
 * one build (#226): 529 MiB on amd64 and 550.8 MiB on arm64. The budget leaves about 10 % above
 * the larger.
 */
const IMAGE_BUDGET_MIB = 606;

/** The image's name in docker/compose.yaml, which CI builds and checks (ci.yml, job "image"). */
const IMAGE_TAG = "pagestone";

const DOCS_LIMIT_TEXT = Object.entries(DOCS_LIMITS)
  .map(([kind, lines]) => `${kind === "." ? "root" : kind}/ ${String(lines)}`)
  .join(", ");

/** What to do when a function, a file or a page grew. A number cannot judge sense. */
const STOP =
  "Stop and read the whole of it; write what you found in the pull request's whole-change check.";
const OR_RAISE = `If reshaping would make it worse, accept the growth with ${UPDATE} --accept-growth and give the reason there; a maintainer decides on every new or raised entry. Never squeeze lines or cut words only to pass the number.`;

const ADVICE: Record<string, string> = {
  code: `The code grew. ${STOP} Then reshape it: extract the jobs it does beside its own (AGENTS.md, "Small units"). ${OR_RAISE} Limits: ${String(CODE_LIMITS.fileLines)} lines per file, ${String(CODE_LIMITS.functionLines)} per function, without blank lines and comments, and complexity ${String(CODE_LIMITS.complexity)}.`,
  unused:
    "Delete the export or the file nobody uses. An export of src/ that only a test or a script uses is product code nobody runs: delete it, or, for a test seam, write @internal in its JSDoc and say why in the pull request. If knip is wrong, say so in knip.json, with the reason; a maintainer decides.",
  duplication:
    'Move the copied code into one function or module that both places import (AGENTS.md, "One place per fact"). If jscpd is wrong, a maintainer decides on an ignore in .jscpd.json.',
  docs: `The page grew. ${STOP} Then reshape it: move detail to a page of its own and link it, write a list or a table instead of prose, or move a section to the page that owns its topic. ${OR_RAISE} Lines per page: ${DOCS_LIMIT_TEXT}.`,
  image: `The container image is over its budget of ${String(IMAGE_BUDGET_MIB)} MiB. Look for what should not be in it, such as a build tool, a package cache or a second browser: \`docker history ${IMAGE_TAG}\` lists the size of each step. If all of it belongs, propose a raise of IMAGE_BUDGET_MIB in scripts/growth.ts with the measurement in the pull request; a maintainer decides (AGENTS.md, "Growth tolerance").`,
  package: `The package is over its budget of ${String(PACKAGE_BUDGET_KIB)} KiB, or the files it carries from dependencies over theirs of ${String(VENDORED_BUDGET_KIB)} KiB. Check the list above for files that should not ship, and the "files" list in package.json. If all of it belongs, raise PACKAGE_BUDGET_KIB in scripts/growth.ts within the growth tolerance in AGENTS.md, with the measurement in the pull request; VENDORED_BUDGET_KIB is a maintainer's decision.`,
};

interface Guard {
  /** No baseline: --accept-growth does not let it pass. */
  fixed?: true;
  /** Runs only when named on the command line, since it needs something only CI has. */
  named?: true;
  /** Measures, and compares with the baseline. `measured` is what --update writes. */
  run: (baseline: Baseline) => Promise<{ measured?: Partial<Baseline>; result: Comparison }>;
}

const kib = (bytes: number) => Math.round((bytes / 1024) * 10) / 10;

/** The files of dependencies the package carries, counted against their own budget. */
const CARRIED_FILES = new Set(CARRIED);

/**
 * The package's own size and that of the files it carries from dependencies, each against its
 * budget, with the largest files of one that is over it.
 */
function checkPackage(): Comparison {
  // the package holds the release build, so the guard measures that, not an empty or stale dist/
  buildPackage();
  const { files } = measurePackage(root);
  const parts = [
    {
      name: "package",
      budget: PACKAGE_BUDGET_KIB,
      files: files.filter((f) => !CARRIED_FILES.has(f.path)),
    },
    {
      name: "carried",
      budget: VENDORED_BUDGET_KIB,
      files: files.filter((f) => CARRIED_FILES.has(f.path)),
    },
  ];
  const grew: string[] = [];
  for (const { name, budget, files: part } of parts) {
    const bytes = part.reduce((sum, file) => sum + file.size, 0);
    const size = `${String(kib(bytes))} KiB in ${String(part.length)} files`;
    console.log(`${name}: ${size}, budget ${String(budget)} KiB`);
    if (bytes <= budget * 1024) continue;
    const largest = [...part].sort((a, b) => b.size - a.size).slice(0, 10);
    grew.push(size, ...largest.map((f) => `  ${f.path}: ${String(kib(f.size))} KiB`));
  }
  return { grew, stale: [] };
}

/** The container image's size against its budget. */
function checkImage(): Comparison {
  const bytes = measureImage(IMAGE_TAG);
  const mib = Math.round((bytes / 1024 / 1024) * 10) / 10;
  console.log(`image: ${String(mib)} MiB, budget ${String(IMAGE_BUDGET_MIB)} MiB`);
  return { grew: bytes <= IMAGE_BUDGET_MIB * 1024 * 1024 ? [] : [`${String(mib)} MiB`], stale: [] };
}

const GUARDS: Record<string, Guard> = {
  code: {
    run: async (base) => {
      const code = await measureCode(root, CODE_FILES, CODE_LIMITS);
      const result = merge(
        compareCounts(base.code.fileLines, code.fileLines, "lines"),
        compareCounts(base.code.functionLines, code.functionLines, "lines"),
        compareCounts(base.code.complexity, code.complexity, "complexity"),
      );
      return { measured: { code }, result };
    },
  },
  unused: {
    run: (base) => {
      const unused = measureUnused(root);
      return Promise.resolve({ measured: { unused }, result: compareLists(base.unused, unused) });
    },
  },
  duplication: {
    fixed: true,
    run: () => Promise.resolve({ result: { grew: measureDuplication(root), stale: [] } }),
  },
  docs: {
    run: (base) => {
      const pages = measureDocs(docsPages(root, NOT_DOCS), DOCS_LIMITS);
      const result = compareCounts(base.docs.pages, pages, "lines");
      return Promise.resolve({ measured: { docs: { pages } }, result });
    },
  },
  package: {
    fixed: true,
    run: () => Promise.resolve({ result: checkPackage() }),
  },
  image: {
    fixed: true,
    named: true,
    run: () => Promise.resolve({ result: checkImage() }),
  },
};

/** The guards' names, as the command line takes them. */
export const GUARD_NAMES = Object.freeze(Object.keys(GUARDS));

/** The guards that run when none is named. */
const DEFAULT_GUARDS = Object.freeze(GUARD_NAMES.filter((name) => !GUARDS[name]?.named));

/** The baseline --update writes: what was measured, the guards not run kept as they were. */
export function nextBaseline(baseline: Baseline, measured: Partial<Baseline>): Baseline {
  return { ...baseline, ...measured };
}

/** The options and guards of a command line, checked. */
export function parseArguments(argv: string[]) {
  const options = new Set(["--update", "--accept-growth"]);
  const unknown = argv.filter((a) => a.startsWith("--") && !options.has(a));
  if (unknown.length > 0) {
    throw new Error(
      `growth: unknown option ${unknown.join(" ")}; the options are ${[...options].join(" and ")}`,
    );
  }
  const names = argv.filter((a) => !a.startsWith("--"));
  const wrong = names.filter((name) => !GUARD_NAMES.includes(name));
  if (wrong.length > 0) {
    throw new Error(
      `growth: no guard ${wrong.join(", ")}; the guards are ${GUARD_NAMES.join(", ")}`,
    );
  }
  const update = argv.includes("--update");
  return {
    update,
    acceptGrowth: update && argv.includes("--accept-growth"),
    names: names.length > 0 ? names : [...DEFAULT_GUARDS],
  };
}

/**
 * Whether one guard's comparison fails, and what to print. Growth fails unless --update
 * --accept-growth writes it into the baseline; a fixed guard always fails on a finding. A stale
 * baseline fails unless --update lowers it.
 */
export function judge(
  name: string,
  { grew, stale }: Comparison,
  options: { update: boolean; acceptGrowth: boolean; fixed: boolean },
) {
  const errors: string[] = [];
  let failed = false;
  if (grew.length > 0) {
    failed = !options.acceptGrowth || options.fixed;
    errors.push(`\n${name}: grew\n  ${grew.join("\n  ")}\n${ADVICE[name] ?? ""}`);
  }
  if (stale.length > 0 && !options.update) {
    failed = true;
    errors.push(
      `\n${name}: smaller than the baseline\n  ${stale.join("\n  ")}\nLower the baseline in this pull request: ${UPDATE}`,
    );
  }
  return { failed, errors };
}

async function main(argv: string[]): Promise<number> {
  const { update, acceptGrowth, names } = parseArguments(argv);
  const baseline = existsSync(BASELINE)
    ? parseBaseline(readFileSync(BASELINE, "utf8"), BASELINE_NAME)
    : EMPTY_BASELINE;
  const measured: Partial<Baseline> = {};
  let failed = false;
  for (const name of names) {
    const guard = GUARDS[name];
    if (!guard) continue;
    const run = await guard.run(baseline);
    Object.assign(measured, run.measured);
    const result = judge(name, run.result, { update, acceptGrowth, fixed: guard.fixed ?? false });
    for (const error of result.errors) console.error(error);
    if (result.errors.length === 0) console.log(`${name}: ok`);
    failed ||= result.failed;
  }
  if (update && !failed) {
    writeFileSync(BASELINE, await formatBaseline(nextBaseline(baseline, measured), BASELINE));
    console.log(`wrote ${BASELINE_NAME}`);
  } else if (update) {
    console.error(
      "\nThe baseline was not written: a guard failed. Fix what it names above; --accept-growth only accepts code, unused exports and docs pages.",
    );
  }
  return failed ? 1 : 0;
}

// whether Node was started with this file; import.meta.main needs Node 24.2, engines allows 24.0
const started = process.argv[1];
if (started && realpathSync(started) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    // a usage error or a tool that failed: its message, not a stack trace
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
