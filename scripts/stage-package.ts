// Builds the npm package, packs it and installs the tarball in a clean folder, as people will
// install it. CI runs it on every pull request; the release workflow (release.yml) runs it before
// it publishes. It prints what the tarball holds and its integrity, and fails when the tarball
// holds a file that does not belong in it or lacks a file of src/ that is not TypeScript, when an
// entry module does not load under plain Node.js, a command does not run, or the installed engine
// cannot render a small report's HTML with its bundled fonts.
//
//   node scripts/stage-package.ts               # the tarball is removed at the end
//   node scripts/stage-package.ts --out <dir>   # the tarball stays in <dir>
//
// In GitHub Actions it writes `file` and `integrity` to the step's outputs.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EXAMPLES } from "../src/engine/examples.ts";
import { TEMPLATE_EXAMPLES, TEMPLATE_FILES } from "../src/engine/templates/examples.ts";
import { BUNDLED_LIBRARIES } from "../src/engine/version.ts";
import { buildPackage, CARRIED, VENDORED } from "./build.ts";

/** The files outside dist/ the package carries: npm adds package.json, README and LICENSE itself. */
const TOP_LEVEL = ["package.json", "README.md", "LICENSE"];
/** The files of examples/ that the commands `example` and `template` write and print. */
const EXAMPLE_FILES = [
  ...EXAMPLES.flatMap(({ files }) => Object.keys(files)),
  ...TEMPLATE_FILES,
].map((file) => `examples/${file}`);
/** What the release build writes into dist/: modules, stylesheets, templates. */
const BUILT = /^dist\/.+(\.js|\.css|\.liquid)$/;

/**
 * Each path of the tarball that does not belong in it, an empty dist/, each file of src/ that is
 * not TypeScript, such as a stylesheet or a template, but is missing from dist/ (tsc copies none of
 * them, the build copies them beside the modules, and the engine reads them at run time), and each
 * file of a dependency the package carries but lacks.
 */
export function packProblems(paths: readonly string[], sources: readonly string[]): string[] {
  const problems = paths
    .filter((path) => ![...TOP_LEVEL, ...EXAMPLE_FILES, ...CARRIED].includes(path))
    .filter((path) => !BUILT.test(path))
    .map((path) => `${path} does not belong in the package`);
  for (const path of CARRIED.filter((carried) => !paths.includes(carried))) {
    problems.push(`${path} is missing: the build makes it from node_modules/`);
  }
  // Mermaid's script is no module of the package
  const modules = paths.filter((path) => path.endsWith(".js") && !CARRIED.includes(path));
  if (modules.length === 0) problems.push("dist/ holds no module");
  for (const source of sources.filter((path) => !path.endsWith(".ts"))) {
    const built = source.replace(/^src\//, "dist/");
    if (!paths.includes(built))
      problems.push(`${built} is missing: ${source} is not in the package`);
  }
  return problems;
}

const root = fileURLToPath(new URL("../", import.meta.url));

/** Runs a command in a folder and returns its standard output; a failure ends the script. */
function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    // npm is a script on Windows, which only a shell starts
    shell: process.platform === "win32",
  });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}`);
  return result.stdout;
}

/**
 * Runs a command of the installed package through npm's link. The script puts `--` before the
 * command on purpose: npx takes a flag such as `--version` after the package's name as its own,
 * prints npm's version and never starts the command.
 */
function npx(command: string, args: string[], cwd: string): string {
  return run("npx", ["--no", "--", command, ...args], cwd);
}

/**
 * Undefined when the first line of `pagestone --version`'s output is the installed version;
 * otherwise what it printed instead.
 */
export function versionProblem(printed: string, version: string): string | undefined {
  const first = printed.split("\n", 1)[0]?.trim();
  return first === version
    ? undefined
    : `pagestone --version printed "${first ?? ""}", not ${version}`;
}

/**
 * The modules staging imports by path: the entry of each part, `dist/<part>/index.js`. The package
 * exports none of them. Its static imports load the rest of the part under plain Node.js, where
 * Node.js strips no types in node_modules, so a .ts import the build left behind fails here. The
 * rule: staging imports only modules that do no work when imported. An entry that starts to do
 * work, such as a server that listens, leaves this pattern and runs as a command instead, like
 * the programs of `bin` (checkInstalled); the template worker runs in the render
 * (renderInstalled). A module that none of these reach is not loaded: knip reports it as unused
 * unless a test or a script imports it.
 */
const ENTRY = /^dist\/[^/]+\/index\.js$/;

/**
 * Renders a small report's HTML with the installed engine, as renderPdf does before it prints, so
 * no Chromium is needed: the template worker starts, the templates and stylesheets are read from
 * dist/, and the bundled fonts from the installed Fontsource packages. The print itself is not
 * checked here; the tests print in Chromium. The report's chart draws with the package's copy of
 * ECharts.
 */
async function renderInstalled(installed: string, request: object): Promise<void> {
  const engine = (await import(
    pathToFileURL(join(installed, "dist/engine/index.js")).href
  )) as typeof import("../src/engine/index.ts");
  const before = builtins();
  const checked = engine.validateRequest(request);
  if (!checked.valid) throw new Error("the installed engine refuses the staging request");
  const locale = engine.resolveLocale(checked.value.locale);
  const tables = engine.readDataSets(checked.value.data, { timeZone: locale.timeZone });
  const html = await engine.renderDocument(checked.value, {
    locale,
    data: (name) => tables.get(name),
  });
  for (const expected of [
    'font-family: "Inter"',
    'font-family: "JetBrains Mono"',
    "Staged",
    "__proto__",
  ]) {
    if (!html.includes(expected)) throw new Error(`the rendered HTML lacks ${expected}`);
  }
  if (builtins() !== before) throw new Error("drawing the chart changed Object.prototype");
}

/** The own field names of Object.prototype and of its functions, to see a field added to them. */
function builtins(): string {
  const prototype = Object.prototype as Record<string, unknown>;
  const names = Object.getOwnPropertyNames(prototype);
  return JSON.stringify([
    names,
    ...names.map((name) => {
      const each = Object.getOwnPropertyDescriptor(prototype, name)?.value as unknown;
      return typeof each === "function" ? Object.getOwnPropertyNames(each) : [];
    }),
  ]);
}

/**
 * Runs the command pagestone-server through npm's link with a wrong setting: it loads the whole
 * server, then stops with exit code 2 before it listens or starts a browser.
 */
function checkServerCommand(clean: string): void {
  const result = spawnSync("npx", ["--no", "--", "pagestone-server"], {
    cwd: clean,
    encoding: "utf8",
    env: { ...process.env, PAGESTONE_SERVER_PORT: "staged" },
    // a server that started after all would never end on its own
    timeout: 60_000,
    shell: process.platform === "win32",
  });
  if (result.status !== 2 || !result.stderr.includes("PAGESTONE_SERVER_PORT")) {
    throw new Error(`pagestone-server did not refuse a wrong setting: ${result.stderr}`);
  }
}

/**
 * The installed package reads the version of each library it carries from its own manifest, the
 * version of the devDependency it was built from: no copy of the library is installed to fall back on.
 */
async function checkBundledVersions(installed: string): Promise<void> {
  const version = (await import(pathToFileURL(join(installed, "dist/engine/version.js")).href)) as {
    bundledVersions: () => Record<string, string>;
  };
  const read = version.bundledVersions();
  for (const name of BUNDLED_LIBRARIES) {
    const built = (
      JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8")) as {
        version: string;
      }
    ).version;
    if (read[name] !== built) {
      throw new Error(
        `the installed package names ${name} ${String(read[name])}, built from ${built}`,
      );
    }
  }
}

/**
 * Each example the installed command writes is the file of the repository, and a valid request,
 * without a warning unless it shows one. Each example template is written too.
 */
function checkExamples(clean: string): void {
  for (const { name, files, data, warns } of EXAMPLES) {
    npx("pagestone", ["example", name], clean);
    for (const file of Object.keys(files)) {
      const written = readFileSync(join(clean, file));
      if (!written.equals(readFileSync(join(root, "examples", file)))) {
        throw new Error(`pagestone example ${name} wrote another ${file} than examples/ holds`);
      }
    }
    const sets = Object.entries(data).flatMap(([set, file]) => ["--data", `${set}=${file}`]);
    const strict = warns === true ? [] : ["--fail-on", "warning"];
    npx("pagestone", ["validate", `${name}.json`, ...strict, ...sets], clean);
  }
  for (const { name } of TEMPLATE_EXAMPLES) {
    npx("pagestone", ["template", "example", name, "--dir", `templates-${name}`], clean);
  }
  npx("pagestone", ["template", "new", "acme"], clean);
}

/**
 * Runs each command of the installed package through npm's link, checks that `--version` names
 * `version`, imports the entry of each part (ENTRY) and renders a report's HTML with the installed
 * engine.
 */
async function checkInstalled(
  clean: string,
  version: string,
  paths: readonly string[],
  bin: Record<string, string>,
): Promise<void> {
  const installed = join(clean, "node_modules", "pagestone");
  const programs = Object.entries(bin).map(([name, target]) => {
    const path = target.replace(/^\.\//, "");
    if (!paths.includes(path)) {
      throw new Error(`bin ${name} names ${target}, which the package does not hold`);
    }
    return path;
  });
  const problem = versionProblem(npx("pagestone", ["--version"], clean), version);
  if (problem !== undefined) throw new Error(problem);
  const heading = { type: "heading", text: "Staged" };
  // a chart from the package's copy of ECharts, its categories named as Object.prototype's fields
  const chart = {
    type: "chart",
    chart: "bar",
    data: "names",
    category: "name",
    series: [{ column: "n" }],
  };
  const names = "name,n\n__proto__,1\ntoString,2\n";
  const report = { schemaVersion: 1, title: "Staged", sections: [{ blocks: [heading, chart] }] };
  const data = [
    { name: "names", format: "csv", content: names, types: [{ column: "n", type: "number" }] },
  ];
  const request = { schemaVersion: 1, report, data };
  writeFileSync(join(clean, "request.json"), JSON.stringify(request));
  npx("pagestone", ["validate", "request.json"], clean);
  checkExamples(clean);
  // finds the installed playwright-core's installer and lists its plan, without a download
  npx("pagestone", ["install-browser", "--dry-run"], clean);
  checkServerCommand(clean);
  for (const path of paths.filter((p) => ENTRY.test(p) && !programs.includes(p))) {
    await import(pathToFileURL(join(installed, path)).href);
  }
  await renderInstalled(installed, request);
  for (const { to } of VENDORED) {
    if (statSync(join(installed, to)).size === 0) throw new Error(`${to} is empty`);
  }
  await checkBundledVersions(installed);
  // the package carries one file each of Mermaid and ECharts, so installing it pulls in neither
  // (#101, #226)
  for (const library of ["mermaid", "echarts", "zrender"]) {
    if (existsSync(join(clean, "node_modules", library))) {
      throw new Error(`installing the package installed ${library}, which it carries itself`);
    }
  }
}

interface Packed {
  filename: string;
  files: { path: string }[];
}

async function stage(out: string): Promise<void> {
  buildPackage();

  // .npmrc runs no lifecycle scripts, so npm pack runs no build of its own: the build ran above
  mkdirSync(out, { recursive: true });
  // npm 10 prints an array, npm 12 an object keyed by package name: one entry either way
  const report = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out], root)) as
    Packed[] | Record<string, Packed>;
  const packed = Object.values(report)[0];
  if (packed === undefined) throw new Error("npm pack reported no tarball");
  const tarball = join(out, packed.filename);
  const paths = packed.files.map((file) => file.path).sort();
  const integrity = `sha512-${createHash("sha512").update(readFileSync(tarball)).digest("base64")}`;
  console.log(`${packed.filename}, ${String(paths.length)} files, ${integrity}`);
  for (const path of paths) console.log(`  ${path}`);
  const sources = run("git", ["ls-files", "src"], root).split("\n").filter(Boolean);
  const problems = packProblems(paths, sources);
  if (problems.length > 0) throw new Error(problems.join("\n"));

  // a folder of its own, outside the repository, so nothing resolves from the repository's
  // node_modules; installed as a user installs it
  const clean = mkdtempSync(join(tmpdir(), "pagestone-stage-"));
  try {
    writeFileSync(join(clean, "package.json"), JSON.stringify({ private: true, type: "module" }));
    run("npm", ["install", tarball, "--ignore-scripts", "--no-audit", "--no-fund"], clean);
    const installed = join(clean, "node_modules", "pagestone");
    const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as {
      version: string;
      bin?: Record<string, string>;
    };
    const expected = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      version: string;
    };
    if (manifest.version !== expected.version) {
      throw new Error(`installed ${manifest.version}, package.json says ${expected.version}`);
    }
    await checkInstalled(clean, manifest.version, paths, manifest.bin ?? {});
    console.log(
      "Installed in a clean folder; the commands run, the entries load, the HTML renders.",
    );
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }

  if (process.env.GITHUB_OUTPUT !== undefined) {
    appendFileSync(process.env.GITHUB_OUTPUT, `file=${packed.filename}\nintegrity=${integrity}\n`);
  }
}

if (import.meta.main) {
  const flag = process.argv.indexOf("--out");
  const keep = flag === -1 ? undefined : process.argv[flag + 1];
  if (flag !== -1 && (keep === undefined || keep.startsWith("-"))) {
    throw new Error("--out needs a folder");
  }
  const out = keep === undefined ? mkdtempSync(join(tmpdir(), "pagestone-pack-")) : resolve(keep);
  try {
    await stage(out);
  } finally {
    if (keep === undefined) rmSync(out, { recursive: true, force: true });
  }
}
