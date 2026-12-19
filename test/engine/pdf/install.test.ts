// The install of the print browser (decision 0007): after a successful install, Pagestone removes
// the builds no installed Pagestone uses, but only in its own folder, and the installer gets none
// of Pagestone's own variables. The builds here are fakes that look complete, and the download
// host is a closed port, so the installer finds nothing to download and nothing leaves the host.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { installerEnv } from "../../../src/engine/pdf/chromium/install.ts";

const temp = mkdtempSync(join(tmpdir(), "pagestone-install-"));
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

const ENGINE = fileURLToPath(new URL("../../../src/engine/index.ts", import.meta.url));
const BROWSERS = fileURLToPath(
  new URL("../../../node_modules/playwright-core/browsers.json", import.meta.url),
);

/** The revisions Playwright installs for the print browser: the shell and FFmpeg. */
const REVISIONS = (
  JSON.parse(readFileSync(BROWSERS, "utf8")) as { browsers: { name: string; revision: string }[] }
).browsers.filter((b) => b.name === "chromium-headless-shell" || b.name === "ffmpeg");

/** Fills `folder` with complete fakes of the current builds and of older ones. */
function fill(folder: string): void {
  const names = [
    ...REVISIONS.map((b) => `${b.name.replaceAll("-", "_")}-${b.revision}`),
    "chromium_headless_shell-1000",
    "ffmpeg-1000",
  ];
  for (const name of names) {
    mkdirSync(join(folder, name), { recursive: true });
    writeFileSync(join(folder, name, "INSTALLATION_COMPLETE"), "");
  }
  writeFileSync(join(folder, "notes.txt"), "not a build");
}

/** Installs in a fresh process with a home of its own; the folder and what it holds after. */
function install(home: string, browsersPath?: string) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: join(home, "AppData"),
    XDG_CACHE_HOME: join(home, ".cache"),
    PLAYWRIGHT_DOWNLOAD_HOST: "http://127.0.0.1:9",
  };
  delete env.PLAYWRIGHT_BROWSERS_PATH;
  delete env.PLAYWRIGHT_SKIP_BROWSER_GC;
  if (browsersPath !== undefined) env.PLAYWRIGHT_BROWSERS_PATH = browsersPath;
  // one run says the folder, the fakes go in, and a second run installs
  const run = (code: string) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", code], { env }).toString();
  const engine = `const engine = await import(${JSON.stringify(ENGINE)});`;
  const folder = run(`${engine} process.stdout.write(engine.browsersFolder().path);`);
  fill(folder);
  const installed = `${engine} const removed = await engine.installPrintBrowser(process.env);
    process.stdout.write(JSON.stringify(removed));`;
  const removed = JSON.parse(run(installed)) as string[];
  return { folder, removed, left: readdirSync(folder).sort() };
}

test("in its own folder, an install removes the builds no Pagestone uses, and nothing else", () => {
  const { folder, removed, left } = install(join(temp, "own"));
  assert.ok(folder.startsWith(join(temp, "own")), folder);
  assert.deepEqual(removed, ["1000"]);
  assert.ok(!left.includes("chromium_headless_shell-1000"), left.join());
  assert.ok(!left.includes("ffmpeg-1000"), left.join());
  for (const b of REVISIONS) {
    assert.ok(left.includes(`${b.name.replaceAll("-", "_")}-${b.revision}`), left.join());
  }
  assert.ok(left.includes("notes.txt"), "a file that is no build stays");
});

test("in a folder PLAYWRIGHT_BROWSERS_PATH names, an install removes nothing", () => {
  const named = join(temp, "named");
  const { folder, removed, left } = install(join(temp, "home-named"), named);
  assert.equal(folder, named);
  assert.deepEqual(removed, []);
  assert.ok(left.includes("chromium_headless_shell-1000"), left.join());
  assert.ok(left.includes("ffmpeg-1000"), left.join());
});

test("the installer gets none of Pagestone's own variables, and Pagestone's folder", () => {
  const env = installerEnv({
    PATH: "/usr/bin",
    HTTPS_PROXY: "http://proxy.example",
    PAGESTONE_AUTH_TOKENS: "secret",
    PAGESTONE_BROWSER_AUTO_INSTALL: "true",
    PLAYWRIGHT_BROWSERS_PATH: "/elsewhere",
  });
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HTTPS_PROXY, "http://proxy.example");
  assert.deepEqual(
    Object.keys(env).filter((name) => name.startsWith("PAGESTONE_")),
    [],
  );
  assert.equal(typeof env.PLAYWRIGHT_BROWSERS_PATH, "string");
  assert.notEqual(env.PLAYWRIGHT_BROWSERS_PATH, "/elsewhere", "the folder of this process wins");
});
