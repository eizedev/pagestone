// The rules of a release that a test can check in the release pull request: what the npm package
// may hold, and that a version in package.json is either unreleased (0.0.0, private) or has its
// section in the changelog. The build, the pack and the install in a clean folder are
// scripts/stage-package.ts, which CI runs as the job "package".
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED, releaseTsc, VENDORED } from "../../scripts/build.ts";
import { packProblems, versionProblem } from "../../scripts/stage-package.ts";
import { VENDORED_ECHARTS } from "../../src/engine/charts/echarts/library.ts";
import { plainNames } from "../../src/engine/charts/echarts/plain-names.ts";
import { VENDORED_MERMAID } from "../../src/engine/pdf/chromium/mermaid-page.ts";

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  version: string;
  private?: boolean;
  bin?: Record<string, string>;
  exports?: unknown;
};

test("the stage check takes pagestone --version only when it names the installed version", () => {
  assert.equal(versionProblem("0.1.0\nPrint browser: build 1260, installed\n", "0.1.0"), undefined);
  // npx without "--" prints npm's own version and never starts the command
  assert.match(versionProblem("12.2.2\n", "0.1.0") ?? "", /12\.2\.2/);
  assert.notEqual(versionProblem("", "0.1.0"), undefined);
});

test("the stage check runs every command through npx after --, so npx takes no flag of the command", () => {
  const stage = readFileSync(new URL("scripts/stage-package.ts", root), "utf8");
  for (const [call] of stage.matchAll(/"npx", \[[^\]]*\]/g)) {
    assert.match(call, /^"npx", \["--no", "--",/, call);
  }
});

test("packProblems accepts the built modules, stylesheets, templates and the files npm adds", () => {
  assert.deepEqual(
    packProblems(
      [
        "LICENSE",
        "README.md",
        "package.json",
        "dist/engine/index.js",
        "dist/engine/tokens/generated/default.css",
        "dist/engine/templates/builtin/report.liquid",
        ...CARRIED,
      ],
      [
        "src/engine/index.ts",
        "src/engine/tokens/generated/default.css",
        "src/engine/templates/builtin/report.liquid",
      ],
    ),
    [],
  );
});

test("packProblems names sources, type declarations and anything else outside the built files", () => {
  assert.deepEqual(
    packProblems(
      [
        "package.json",
        "dist/engine/index.js",
        "src/engine/index.ts",
        "dist/engine/x.ts",
        "dist/engine/index.d.ts",
        ".env",
        ...CARRIED,
      ],
      [],
    ),
    [
      "src/engine/index.ts does not belong in the package",
      "dist/engine/x.ts does not belong in the package",
      "dist/engine/index.d.ts does not belong in the package",
      ".env does not belong in the package",
    ],
  );
});

test("packProblems names a file of src/ that is not TypeScript and is missing from dist/", () => {
  const sources = [
    "src/engine/index.ts",
    "src/engine/blocks/blocks.css",
    "src/engine/templates/builtin/report.liquid",
  ];
  const packed = [
    "package.json",
    "dist/engine/index.js",
    "dist/engine/blocks/blocks.css",
    ...CARRIED,
  ];
  assert.deepEqual(packProblems(packed, sources), [
    "dist/engine/templates/builtin/report.liquid is missing: src/engine/templates/builtin/report.liquid is not in the package",
  ]);
  assert.deepEqual(
    packProblems([...packed, "dist/engine/templates/builtin/report.liquid"], sources),
    [],
  );
});

test("packProblems fails a package without a built module", () => {
  assert.deepEqual(packProblems(["package.json", "README.md", ...CARRIED], []), [
    "dist/ holds no module",
  ]);
});

test("the package carries Mermaid's and ECharts' builds with their licences, where the engine reads them", () => {
  const packed = ["package.json", "dist/engine/index.js"];
  assert.deepEqual(
    packProblems(packed, []),
    CARRIED.map((path) => `${path} is missing: the build makes it from node_modules/`),
  );
  // each with its licence, and its manifest, which names its version for the started line and SBOMs
  for (const library of ["mermaid", "echarts"]) {
    assert.ok(CARRIED.includes(`dist/vendor/${library}/LICENSE`), library);
    assert.ok(CARRIED.includes(`dist/vendor/${library}/package.json`), library);
  }
  // ECharts' build holds code of d3 and zrender: their licences travel with it, d3's where ECharts' LICENSE points
  for (const licence of ["licenses/LICENSE-d3", "zrender-LICENSE"]) {
    assert.ok(CARRIED.includes(`dist/vendor/echarts/${licence}`), licence);
  }
  // the engine's modules sit in dist/ as in src/, so their addresses name the copies the build makes
  for (const carried of [VENDORED_MERMAID, VENDORED_ECHARTS]) {
    const engineReads = fileURLToPath(carried).replace(fileURLToPath(root), "");
    assert.ok(CARRIED.includes(engineReads.replace(/^src\//, "dist/")), engineReads);
  }
});

test("the package's copy of ECharts' build keys its LRU caches with plain names", () => {
  const echarts = VENDORED.find(({ to }) => to.endsWith("/echarts.esm.min.mjs"));
  assert.equal(echarts?.patch, plainNames);
  const source = readFileSync(new URL(`node_modules/${echarts.from}`, root), "utf8");
  const copy = echarts.patch(source);
  assert.ok(!copy.includes("this._map={}"));
  assert.equal(copy.split("this._map=Object.create(null)").length - 1, 2);
});

test("the release build leaves out the modules only scripts/ reads: the tokens' source and the configuration schema with its sentences", () => {
  // the files tsc compiles into dist/, after tsconfig.build.json's include, exclude and imports
  const listed = releaseTsc(["--listFilesOnly"], "pipe");
  assert.equal(listed.status, 0, listed.stderr);
  const compiled = listed.stdout.split(/\r?\n/).map((path) => path.replaceAll("\\", "/"));
  assert.ok(compiled.some((path) => path.endsWith("/src/engine/tokens/generated/default.ts")));
  assert.ok(!compiled.some((path) => path.endsWith("/src/engine/tokens/default.ts")));
  assert.ok(compiled.some((path) => path.endsWith("/src/engine/settings/settings.ts")));
  assert.ok(!compiled.some((path) => path.endsWith("/src/engine/settings/schema.ts")));
  assert.ok(!compiled.some((path) => path.endsWith("/src/engine/settings/meanings.ts")));
});

test("package.json is unreleased and private, or released with its command and changelog section", () => {
  if (manifest.version === "0.0.0") {
    // the guard against an early publish; the release pull request of 0.1.0 removes it
    assert.equal(manifest.private, true, "version 0.0.0 stays private");
    return;
  }
  assert.notEqual(manifest.private, true, `version ${manifest.version} must not be private`);
  // the commands are public interface (docs/versioning.md): a release ships them
  for (const command of ["pagestone", "pagestone-server"]) {
    assert.ok(
      manifest.bin?.[command],
      `version ${manifest.version} has the command ${command} in bin`,
    );
  }
  const changelog = readFileSync(new URL("CHANGELOG.md", root), "utf8");
  const heading = new RegExp(
    `^## \\[${manifest.version.replaceAll(".", "\\.")}\\] - \\d{4}-\\d{2}-\\d{2}$`,
    "m",
  );
  assert.match(changelog, heading, `CHANGELOG.md has "## [${manifest.version}] - <date>"`);
});

// Words that are true only before the first release. The docs never use them, so the site, which
// follows releases, never shows them. The README's note may until the release pull request of
// 0.1.0, which removes it. The list names the wordings the pages used; a new one is added here.
const UNRELEASED =
  /no release yet|not released yet|nothing is released|not on npm yet|until the first release|from the first release|from 0\.1\.0 on|once the image exists|early development/gi;

/** The Markdown files people read about the product: the README, SECURITY.md and the docs pages. */
function readerPages(): string[] {
  const docs = readdirSync(new URL("docs/", root), { recursive: true, encoding: "utf8" })
    .map((name) => `docs/${name.split("\\").join("/")}`)
    .filter((path) => path.endsWith(".md") && !path.startsWith("docs/decisions/"));
  return ["README.md", "SECURITY.md", ...docs];
}

test("only the README of an unreleased version says that Pagestone is not released", () => {
  const unreleased = manifest.version === "0.0.0";
  // whitespace joined, so a phrase the line wrap splits is found too
  const found = readerPages().flatMap((path) =>
    [...readFileSync(new URL(path, root), "utf8").replace(/\s+/g, " ").matchAll(UNRELEASED)].map(
      ([phrase]) => `${path}: ${phrase}`,
    ),
  );
  const allowed = (place: string) => unreleased && place.startsWith("README.md:");
  assert.deepEqual(
    found.filter((place) => !allowed(place)),
    [],
  );
  if (unreleased) assert.equal(found.length, 1, "the README says once that 0.1.0 is not out");
});

test("the package exports no JavaScript module: they are not public interface", () => {
  // docs/versioning.md: the modules inside the package can change in any release, so nothing in
  // dist/ can be imported; the commands of bin are the way in
  assert.deepEqual(manifest.exports, { "./package.json": "./package.json" });
});

test("the Kubernetes manifest runs the image by the digest that was checked", () => {
  const example = readFileSync(new URL("docker/kubernetes.example.yaml", root), "utf8");
  const images = [...example.matchAll(/^\s*image: (\S+)/gm)].map(([, image]) => image);
  assert.deepEqual(images, ["ghcr.io/eizedev/pagestone@sha256:<digest>"]);
  const page = readFileSync(new URL("docs/getting-started/kubernetes.md", root), "utf8");
  const check = page.indexOf("(container.md#container-image)");
  assert.ok(check > 0, "the page checks the image on the container page");
  assert.ok(
    check < page.indexOf("kubectl apply"),
    "the check comes before the manifest is applied",
  );
  assert.match(example, /image value with the image whose signature you checked/);
});

test("the container page runs the release's files and the image of its minor line", () => {
  // the docs site follows releases, so the page clones the tag of the release people read it for
  // and runs the image of its line; before the first release, that is 0.1.0. A release pull
  // request that changes the version changes the page with it.
  const version = manifest.version === "0.0.0" ? "0.1.0" : manifest.version;
  const line = version.replace(/\.\d+$/, "");
  const page = readFileSync(new URL("docs/getting-started/container.md", root), "utf8");
  // every published tag the page names is the release's minor line
  const tags = [...page.matchAll(/ghcr\.io\/eizedev\/pagestone:([^\s`"')]+)/g)];
  assert.ok(tags.length > 0, "the page names the published image");
  for (const [, tag] of tags) assert.equal(tag, line);
  assert.ok(
    page.includes(`docker buildx imagetools inspect ghcr.io/eizedev/pagestone:${line} `),
    "the first block resolves the published image's digest",
  );
  // the signature is checked before anything runs the image
  assert.ok(page.indexOf('cosign verify "$PAGESTONE_IMAGE"') < page.indexOf("compose.yaml up "));
  assert.ok(
    page.includes(`git clone --depth 1 --branch v${version} `),
    `the page clones v${version}`,
  );
});

test("the first try, the command without a server and the recipes take the image and the files of the release", () => {
  const version = manifest.version === "0.0.0" ? "0.1.0" : manifest.version;
  const line = version.replace(/\.\d+$/, "");
  // what each has to name: the image, files at the release's tag or both
  const both = { image: true, files: true };
  const pages = {
    "README.md": both,
    "docs/getting-started/index.md": both,
    "docs/getting-started/without-a-server.md": both,
    "docs/recipes/web-application.md": both,
    "docs/recipes/service-reports.md": both,
    "docs/recipes/gitlab-ci.md": { image: false, files: true },
    "recipes/service-reports/print.sh": { image: true, files: false },
    "recipes/service-reports/gitlab-ci.yml": { image: true, files: false },
  };
  for (const [path, names] of Object.entries(pages)) {
    const page = readFileSync(new URL(path, root), "utf8");
    const images = [...page.matchAll(/ghcr\.io\/eizedev\/pagestone:([^\s`"')]+)/g)];
    const files = [
      ...page.matchAll(/raw\.githubusercontent\.com\/eizedev\/pagestone\/([^/]+)\/(\S+)/g),
    ];
    assert.deepEqual({ image: images.length > 0, files: files.length > 0 }, names, path);
    for (const [, tag] of images) assert.equal(tag, line, path);
    for (const [, tag, file] of files) {
      assert.equal(tag, `v${version}`, path);
      assert.ok(existsSync(new URL(file ?? "", root)), `${path}: ${file ?? ""}`);
    }
  }
});

test("the MCP and service pages take the package of the release's minor line", () => {
  // npx takes the latest release a name allows; the minor line keeps a client on the fixes of the
  // release people read the page for. A release pull request that changes the minor changes it.
  const version = manifest.version === "0.0.0" ? "0.1.0" : manifest.version;
  const line = version.replace(/\.\d+$/, "");
  const page = readFileSync(new URL("docs/reference/mcp.md", root), "utf8");
  const started = [...page.matchAll(/"args": \[[^\]]*?"(pagestone[^"]*)"/g)].map(
    ([, name]) => name,
  );
  assert.ok(started.length > 0, "the page starts the package with npx");
  for (const name of started) assert.equal(name, `pagestone@${line}`);
  const service = readFileSync(new URL("docs/getting-started/service.md", root), "utf8");
  assert.match(service, new RegExp(`--ignore-scripts pagestone@${line.replace(".", "\\.")}\\n`));
  assert.ok(service.includes(`\`@${line}\`, the minor version`), "the service page says which");
});
