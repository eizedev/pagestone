// The install of the print browser (decision 0007): after a successful install, Pagestone removes
// the builds no installed Pagestone uses, but only in its own folder, and the installer gets none
// of Pagestone's own variables. The builds here are fakes that look complete, and the download
// host is a closed port, so the installer finds nothing to download and nothing leaves the host.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, suite, test } from "node:test";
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

/**
 * How a process ends that installs a missing print browser and gets SIGTERM during the download,
 * from a server that never answers: its signal or exit code, and what it wrote. `before` is code it
 * runs first.
 */
async function stopped(name: string, before = "") {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const code = `${before}
    const engine = await import(${JSON.stringify(ENGINE)});
    await engine.installPrintBrowser(process.env).catch(() => undefined);
    process.stdout.write("went on");`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: join(temp, name),
      PLAYWRIGHT_DOWNLOAD_HOST: `http://127.0.0.1:${String(port)}`,
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  await once(server, "request");
  child.kill("SIGTERM");
  const [exit, signal] = (await once(child, "close")) as [number | null, string | null];
  server.closeAllConnections();
  server.close();
  return { exit, signal, output };
}

// Windows ends a process on a signal without asking it
suite("a stop during an install", { skip: process.platform === "win32" }, () => {
  test("ends the process by the signal, so nothing goes on to print", async () => {
    assert.deepEqual(await stopped("stop"), { exit: null, signal: "SIGTERM", output: "" });
  });

  test("leaves the end to a listener of the process's own, such as the server's", async () => {
    const own = 'process.once("SIGTERM", () => process.stdout.write("closing, "));';
    const told = { exit: 0, signal: null, output: "closing, went on" };
    assert.deepEqual(await stopped("own", own), told);
  });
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
