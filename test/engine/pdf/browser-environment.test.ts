// The browser gets only the environment it needs: a variable of the server's own, such as a secret
// passed by environment, does not reach Chromium, and neither does one that changes how it starts
// or what it loads. The test reads the environment of the running browser process, so it sees what
// Chromium got, not what was asked for.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Browser } from "playwright-core";
import { browserEnvironment } from "../../../src/engine/pdf/chromium/browser-environment.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";

/** The process id of a browser's main process. */
async function browserProcess(browser: Browser): Promise<number> {
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    const main = processInfo.find((info) => info.type === "browser");
    assert.ok(main !== undefined, "the browser names no main process");
    return main.id;
  } finally {
    await session.detach();
  }
}

/**
 * The environment of process `pid`, as text that holds each variable as `NAME=value`: on Linux
 * from /proc, separated by NUL; elsewhere from `ps`, which lists it after the command line.
 */
function environmentOf(pid: number): string {
  if (process.platform === "linux") {
    return `\0${readFileSync(`/proc/${String(pid)}/environ`, "latin1")}`;
  }
  return execFileSync("ps", ["-E", "-ww", "-o", "command=", "-p", String(pid)], {
    encoding: "latin1",
  });
}

/** Whether `env`, as environmentOf gives it, sets the variable `name`. */
const sets = (env: string, name: string) => new RegExp(`[\\0 ]${name}=`).test(env);

test("the running browser gets no variable of the server's own and none that steers it", async () => {
  process.env.PAGESTONE_TEST_SECRET = "a secret of the server";
  // set but empty, Chromium on Linux starts without its setuid sandbox
  process.env.CHROME_DEVEL_SANDBOX = "";
  let browser: Browser | undefined;
  try {
    browser = await startChromium();
    const env = environmentOf(await browserProcess(browser));
    // the check reads what it means to: the environment of this browser
    assert.ok(sets(env, "TMPDIR"), "the browser's environment was not read");
    assert.equal(sets(env, "PAGESTONE_TEST_SECRET"), false);
    assert.equal(sets(env, "CHROME_DEVEL_SANDBOX"), false);
  } finally {
    if (browser !== undefined) await closeChromium(browser);
    delete process.env.PAGESTONE_TEST_SECRET;
    delete process.env.CHROME_DEVEL_SANDBOX;
  }
});

test("the browser's environment holds the variables it needs and TMPDIR, its own folder", () => {
  const env = browserEnvironment(
    {
      HOME: "/home/report",
      FONTCONFIG_FILE: "/etc/fonts/fonts.conf",
      TMPDIR: "/tmp",
      PAGESTONE_OIDC_CLIENT_SECRET: "secret",
      CHROME_DEVEL_SANDBOX: "",
      LD_PRELOAD: "/tmp/hook.so",
      LD_LIBRARY_PATH: "/tmp/lib",
      DYLD_INSERT_LIBRARIES: "/tmp/hook.dylib",
      HTTPS_PROXY: "http://proxy.example:3128",
      SSLKEYLOGFILE: "/tmp/keys",
      LANG: "de_CH.UTF-8",
      PATH: "/usr/bin",
    },
    "/tmp/print-browser/temp",
  );
  assert.deepEqual(env, {
    HOME: "/home/report",
    FONTCONFIG_FILE: "/etc/fonts/fonts.conf",
    TMPDIR: "/tmp/print-browser/temp",
  });
});

test("a variable that is not set stays out of the browser's environment", () => {
  const env = browserEnvironment({ XDG_DATA_HOME: "/data", SystemRoot: "C:\\Windows" }, "/temp");
  assert.deepEqual(Object.keys(env).sort(), ["SystemRoot", "TMPDIR", "XDG_DATA_HOME"]);
});
