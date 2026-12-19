// The folder of the print browser and the state of its build (decision 0007): Pagestone's own
// folder unless PLAYWRIGHT_BROWSERS_PATH names one, chosen before Playwright reads the variable,
// and installed, missing or outdated by what the folder holds. No test downloads anything.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  browserBuild,
  browsersFolderOf,
  missingMessage,
  printBrowser,
} from "../../../src/engine/pdf/chromium/browsers-folder.ts";

const temp = mkdtempSync(join(tmpdir(), "pagestone-browsers-folder-"));
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

const SRC = fileURLToPath(new URL("../../../src/", import.meta.url));
const TEST = fileURLToPath(new URL("../../", import.meta.url));
const FOLDER_MODULE = fileURLToPath(
  new URL("../../../src/engine/pdf/chromium/browsers-folder.ts", import.meta.url),
);

/** A folder holding a complete build of the print browser for each revision. */
function folderWith(name: string, revisions: string[], incomplete: string[] = []) {
  const path = join(temp, name);
  mkdirSync(path, { recursive: true });
  for (const revision of [...revisions, ...incomplete]) {
    const build = join(path, `chromium_headless_shell-${revision}`);
    mkdirSync(build);
    if (revisions.includes(revision)) writeFileSync(join(build, "INSTALLATION_COMPLETE"), "");
  }
  return { path, own: true };
}

test("without PLAYWRIGHT_BROWSERS_PATH, the folder is Pagestone's own, beside Playwright's", () => {
  const linux = browsersFolderOf({}, "linux");
  assert.deepEqual(linux, { path: join(homedir(), ".cache", "pagestone", "browsers"), own: true });
  const xdg = browsersFolderOf({ XDG_CACHE_HOME: "/var/cache/me" }, "linux");
  assert.equal(xdg.path, join("/var/cache/me", "pagestone", "browsers"));
  const mac = browsersFolderOf({}, "darwin");
  assert.equal(mac.path, join(homedir(), "Library", "Caches", "pagestone", "browsers"));
  const windows = browsersFolderOf({ LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }, "win32");
  assert.equal(windows.path, join("C:\\Users\\me\\AppData\\Local", "pagestone", "browsers"));
  assert.equal(browsersFolderOf({ PLAYWRIGHT_BROWSERS_PATH: "" }, "linux").own, true);
});

test("PLAYWRIGHT_BROWSERS_PATH names the folder, which is then not Pagestone's own", () => {
  assert.deepEqual(browsersFolderOf({ PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers" }), {
    path: "/opt/browsers",
    own: false,
  });
  const relativeOne = browsersFolderOf({ PLAYWRIGHT_BROWSERS_PATH: "b", INIT_CWD: "/srv/app" });
  assert.deepEqual(relativeOne, { path: join("/srv/app", "b"), own: false });
  const inPackage = browsersFolderOf({ PLAYWRIGHT_BROWSERS_PATH: "0" });
  assert.equal(inPackage.own, false);
  assert.match(inPackage.path, /playwright-core[/\\]\.local-browsers$/);
});

test("Playwright looks in Pagestone's own folder once the engine is loaded", () => {
  // a fresh process with a home of its own: the engine is imported before playwright-core
  const home = join(temp, "home");
  mkdirSync(home);
  const script = `await import(${JSON.stringify(FOLDER_MODULE)});
    const { chromium } = await import("playwright-core");
    process.stdout.write(chromium.executablePath());`;
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.PLAYWRIGHT_BROWSERS_PATH;
  delete env.XDG_CACHE_HOME;
  const path = execFileSync(process.execPath, ["--input-type=module", "-e", script], { env });
  const shown = path.toString();
  assert.ok(shown.startsWith(home), shown);
  assert.match(shown, /[/\\]pagestone[/\\]browsers[/\\]chromium-\d+[/\\]/);
});

test("every module that loads playwright-core chooses the folder first, the tests' too", () => {
  const files = [SRC, TEST]
    .flatMap((root) => readdirSync(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
  // a value import, not `import type`: only those load the package
  const loading = /^import (?!type )[^;]*from "playwright-core";/m;
  const users = files.filter((file) => loading.test(readFileSync(file, "utf8")));
  assert.ok(users.length >= 4, users.join(", "));
  for (const file of users) {
    const imports = readFileSync(file, "utf8").match(/^import [^;]*;/gm) ?? [];
    assert.match(imports[0] ?? "", /"(?:\.{1,2}\/)+(?:[\w-]+\/)*browsers-folder\.ts";$/, file);
  }
});

test("the build is installed, missing, or outdated when only older builds are complete", () => {
  const { revision } = browserBuild();
  const older = String(Number(revision) - 5);
  const oldest = String(Number(revision) - 9);
  const newer = String(Number(revision) + 1);
  assert.equal(printBrowser(folderWith("empty", [])).state, "missing");
  assert.equal(printBrowser({ path: join(temp, "none"), own: true }).state, "missing");
  assert.equal(printBrowser(folderWith("current", [revision, older])).state, "installed");
  const outdated = printBrowser(folderWith("outdated", [oldest, older]));
  assert.equal(outdated.state, "outdated");
  assert.deepEqual(outdated.older, [older, oldest]);
  // a build cut off in its download, and a newer build, are no older build of this one
  assert.equal(printBrowser(folderWith("half", [newer], [older])).state, "missing");
  assert.equal(printBrowser(folderWith("half-current", [older], [revision])).state, "outdated");
});

test("the message tells missing from outdated, and names no folder", () => {
  const { revision } = browserBuild();
  const missing = missingMessage(printBrowser(folderWith("m", [])));
  assert.match(
    missing,
    /^The print browser Chrome Headless Shell [\d.]+ \(build \d+\) is not installed\.$/,
  );
  const old = String(Number(revision) - 3);
  const outdated = missingMessage(printBrowser(folderWith("o", [old])));
  assert.match(outdated, new RegExp(`Only an older build \\(${old}\\) is there`));
  assert.ok(!outdated.includes(temp) && !missing.includes(temp));
});
