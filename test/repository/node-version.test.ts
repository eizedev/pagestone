// Which Node.js versions Pagestone runs on. .node-version holds the major version of what Pagestone
// runs itself: CI installs it from there (actions/setup-node's node-version-file), the container
// image's base image is of that major version, and the Node.js types follow it. npm users may also
// run an older long-term support line while Node.js still supports it: package.json's engines name
// the current major version open-ended and each older line from its lowest working release up to its
// end (jsdom needs 24.15.0), CI runs the unit tests on each older line too, and the pages that name
// the requirement say the same as engines.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const major = read(".node-version").trim();

interface Manifest {
  engines?: { node?: string };
  devDependencies?: Record<string, string>;
}
const manifest = JSON.parse(read("package.json")) as Manifest;

test(".node-version holds a major version only", () => {
  assert.match(major, /^\d+$/);
});

// engines as `>=24.15.0 <25 || >=26.0.0`: each older line bounded by its next major, the current one last
const ranges = (manifest.engines?.node ?? "").split(" || ");
const current = /^>=(\d+)\.0\.0$/.exec(ranges.at(-1) ?? "");
const older = ranges.slice(0, -1).map((range) => {
  const [, line = "", minor = "", next = ""] = /^>=(\d+)\.(\d+)\.\d+ <(\d+)$/.exec(range) ?? [];
  return { range, line, minor, next };
});

test("package.json's engines allow the major version of .node-version and later", () => {
  assert.ok(current, `engines.node is ${String(manifest.engines?.node)}`);
  assert.equal(current[1], major);
});

test("each older line in engines is a long-term support line below it, up to its end", () => {
  for (const { range, line, next } of older) {
    assert.ok(line, `${range} is not >=major.minor.patch <major+1`);
    assert.equal(Number(next), Number(line) + 1, range);
    assert.ok(Number(line) < Number(major), range);
    // odd major versions never become long-term support releases
    assert.equal(Number(line) % 2, 0, range);
  }
});

test("CI runs the unit tests on each older line in engines", () => {
  const ci = read(".github/workflows/ci.yml");
  // a matrix entry of the test check with its own Node.js line, which setup-node installs
  assert.ok(
    ci.includes("node-version: ${{ matrix.node }}"),
    "setup-node does not take matrix.node",
  );
  const tested = [...ci.matchAll(/- check: test\n\s+run: npm test\n\s+node: "(\d+)"$/gm)].map(
    ([, line]) => line,
  );
  assert.deepEqual(
    tested,
    older.map(({ line }) => line),
  );
});

test("the pages that name the required Node.js versions say what engines says", () => {
  const named = [
    ...older.map(({ line, minor }) => `Node.js ${line} from ${line}.${minor}`),
    `Node.js ${major} or later`,
  ].join(", or ");
  for (const page of [
    "PRODUCT.md",
    "README.md",
    "docs/getting-started/index.md",
    "docs/getting-started/quick-start.md",
    "docs/getting-started/without-a-server.md",
  ]) {
    assert.ok(read(page).replace(/\s+/g, " ").includes(named), `${page} does not say "${named}"`);
  }
});

// The types allow no API newer than that version; the unit tests on the older lines catch one they lack.
test("the Node.js types are of that version", () => {
  assert.equal(manifest.devDependencies?.["@types/node"]?.split(".")[0], major);
});

test("the release's publish job, which has no checkout to read .node-version from, names it", () => {
  const release = read(".github/workflows/release.yml");
  const versions = [...release.matchAll(/^\s+node-version: "(\d+)"$/gm)].map(
    ([, version]) => version,
  );
  assert.deepEqual(versions, [major]);
});

test("every workflow takes the newest release of its Node.js line, not the runner's cached one", () => {
  for (const file of readdirSync(new URL(".github/workflows/", root))) {
    const steps = read(`.github/workflows/${file}`).split(/^\s+- /m);
    for (const step of steps.filter((text) => text.startsWith("uses: actions/setup-node@"))) {
      assert.match(step, /^\s+check-latest: true$/m, file);
    }
  }
});

test("the container image's base image is of that major version, pinned alike in each stage", () => {
  // the docs stage names the base image again, to run on the build machine's platform
  const bases = [
    ...read("docker/Dockerfile").matchAll(
      /^FROM (?:--platform=\$BUILDPLATFORM )?node:(\d+)-(\S+)/gm,
    ),
  ];
  assert.deepEqual(
    bases.map(([, version]) => version),
    [major, major],
  );
  for (const [, , rest] of bases) {
    assert.match(
      rest ?? "",
      /@sha256:[0-9a-f]{64}$/,
      "each stage pins the base image by its digest",
    );
  }
  assert.equal(
    new Set(bases.map(([, , rest]) => rest)).size,
    1,
    "every stage pins the same base image: Dependabot raises both FROM lines; set the other one like it",
  );
});
