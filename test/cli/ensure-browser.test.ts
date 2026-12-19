// A render without its print browser (decision 0007): it installs only with consent, a yes in the
// terminal or browser.autoInstall, and otherwise downloads nothing and names the ways to install
// it. The installer and the terminal are fakes here, so nothing is downloaded; browser.test.ts
// and render.test.ts run the command itself.
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import {
  canAsk,
  ensureBrowser,
  SIZE_MEASURED_FOR,
  type BrowserSteps,
} from "../../src/cli/browser.ts";
import type { Io } from "../../src/cli/commands.ts";
import { CliError, EXIT_CODES } from "../../src/cli/problems.ts";
import { browserBuild } from "../../src/engine/pdf/chromium/browsers-folder.ts";
import { BrowserInstallError, type PrintBrowser } from "../../src/engine/index.ts";

const BUILD = { title: "Chrome Headless Shell", version: "159.0.8154.6", revision: "1255" };
const FOLDER = { path: "/home/me/.cache/pagestone/browsers", own: true };

/** A print browser in the fake folder, in `state`. */
const browser = (state: PrintBrowser["state"]): PrintBrowser => ({
  build: BUILD,
  folder: FOLDER,
  state,
  older: state === "outdated" ? ["1250"] : [],
});

/** Fake steps that count what was done, and an installer that may fail. */
function steps(state: PrintBrowser["state"], fails = false) {
  const done = { plans: 0, installs: [] as (NodeJS.WritableStream | undefined)[] };
  const fake: BrowserSteps = {
    printBrowser: () => browser(state),
    installPlan: () => {
      done.plans += 1;
      return Promise.resolve({ text: "", locations: [], host: "mirror.example" });
    },
    installPrintBrowser: (_env, pass) => {
      done.installs.push(pass);
      if (fails) {
        const run = { code: 1, signal: null, stdout: "Error: download failed", stderr: "" };
        return Promise.reject(new BrowserInstallError(run));
      }
      return Promise.resolve([]);
    },
  };
  return { fake, done };
}

/** Streams of a terminal, or of a pipe, with `typed` on standard input. */
function io(typed: string | undefined, tty: boolean) {
  const stdin = Object.assign(new PassThrough(), { isTTY: tty });
  if (typed !== undefined) stdin.end(typed);
  const stderr = Object.assign(new PassThrough(), { isTTY: tty });
  let written = "";
  stderr.on("data", (chunk: Buffer) => (written += chunk.toString()));
  const streams: Io = { stdin, stdout: new PassThrough(), stderr, env: {} };
  return { streams, written: () => written };
}

const options = (autoInstall: boolean, canAsk: boolean) => ({ name: "acme", autoInstall, canAsk });

test("an installed browser asks nothing and installs nothing", async () => {
  const { fake, done } = steps("installed");
  const terminal = io(undefined, true);
  await ensureBrowser(terminal.streams, options(true, true), fake);
  assert.deepEqual(done, { plans: 0, installs: [] });
  assert.equal(terminal.written(), "");
});

test("with browser.autoInstall it installs without asking and says so in one line", async () => {
  const { fake, done } = steps("missing");
  const pipe = io(undefined, false);
  await ensureBrowser(pipe.streams, options(true, false), fake);
  assert.equal(done.installs.length, 1);
  assert.equal(done.plans, 0);
  const lines = pipe.written().split("\n").filter(Boolean);
  assert.equal(lines.length, 1);
  assert.match(
    lines[0] ?? "",
    /^acme: installing the print browser Chrome Headless Shell 159\.0\.8154\.6 \(build 1255\) into \/home\/me\/\.cache\/pagestone\/browsers/,
  );
});

test("in a terminal it asks once, naming size, source and folder, and installs on yes or Enter", async () => {
  for (const typed of ["y\n", "\n", "YES\n"]) {
    const { fake, done } = steps("outdated");
    const terminal = io(typed, true);
    await ensureBrowser(terminal.streams, options(false, true), fake);
    assert.equal(done.installs.length, 1, typed);
    assert.ok(done.installs[0] !== undefined, "the progress goes to standard error");
    const said = terminal.written();
    assert.match(said, /Only an older build \(1250\) is there/);
    assert.match(
      said,
      /Install it now\? It downloads about \d+ to \d+ MB from mirror\.example into \/home\/me\/\.cache\/pagestone\/browsers\. \[Y\/n\] /,
    );
    assert.equal(said.match(/\[Y\/n\]/g)?.length, 1, "asked once");
  }
});

test("in a terminal, no or the end of input installs nothing and names the ways", async () => {
  for (const typed of ["n\n", "no\n", "later\n", ""]) {
    const { fake, done } = steps("missing");
    const terminal = io(typed, true);
    const failed = await ensureBrowser(terminal.streams, options(false, true), fake).catch(
      (error: unknown) => error,
    );
    assert.ok(failed instanceof CliError, JSON.stringify(typed));
    assert.equal(failed.problem.code, "browser-missing");
    assert.equal(failed.exit, EXIT_CODES.engine);
    assert.deepEqual(done.installs, [], JSON.stringify(typed));
    // the end of input brings no line of its own, so the error must not follow on the question's
    assert.ok(terminal.written().endsWith("[Y/n] " + (typed === "" ? "\n" : "")), typed);
  }
});

test("a render asks only in a terminal, with its request from a file, and not in CI", () => {
  const ask = (tty: boolean, request: string, env: NodeJS.ProcessEnv = {}) =>
    canAsk({ ...io(undefined, tty).streams, env }, request);
  assert.equal(ask(true, "request.json"), true);
  assert.equal(ask(false, "request.json"), false);
  assert.equal(ask(true, "-"), false, "standard input holds the request");
  assert.equal(ask(true, "request.json", { CI: "true" }), false);
  assert.equal(ask(true, "request.json", { CI: "" }), true);
});

test("without a terminal or the setting it downloads nothing, asks nothing, and lists every way", async () => {
  const { fake, done } = steps("outdated");
  const pipe = io("y\n", false);
  const failed = await ensureBrowser(pipe.streams, options(false, false), fake).catch(
    (error: unknown) => error,
  );
  assert.ok(failed instanceof CliError);
  assert.equal(failed.problem.code, "browser-missing");
  assert.match(failed.problem.message, /is not installed\. Only an older build \(1250\) is there/);
  const hint = (failed.problem.hint ?? "").split("\n");
  assert.equal(
    hint[0],
    "It looks for it in /home/me/.cache/pagestone/browsers. Install it in one of these ways:",
  );
  assert.match(
    hint[1] ?? "",
    /--auto-install.*browser\.autoInstall.*PAGESTONE_BROWSER_AUTO_INSTALL=true/,
  );
  assert.equal(hint[2], '- run "pagestone install-browser" once');
  assert.match(hint[3] ?? "", /container image/);
  assert.deepEqual(done, { plans: 0, installs: [] });
  assert.equal(pipe.written(), "");
});

test("a failed install exits with 4 and browser-install, with Playwright's reason", async () => {
  const { fake } = steps("missing", true);
  const failed = await ensureBrowser(
    io(undefined, false).streams,
    options(true, false),
    fake,
  ).catch((error: unknown) => error);
  assert.ok(failed instanceof CliError);
  assert.equal(failed.exit, EXIT_CODES.engine);
  assert.equal(failed.problem.code, "browser-install");
  assert.match(failed.problem.hint ?? "", /Playwright said: Error: download failed/);
});

test("the size in the question was measured for the build Playwright names", () => {
  // measure the download again (src/cli/browser.ts) and name the new build there
  assert.equal(browserBuild().revision, SIZE_MEASURED_FOR);
});
