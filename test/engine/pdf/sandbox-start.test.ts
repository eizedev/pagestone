// A host that does not let Chromium set up its sandbox: a browser that ends with one of Chromium's
// sandbox failures fails with the code `browser-sandbox`, whose answer links the sandbox section and gives
// no install hint, and any other failure stays `browser-launch`; a missing system library is named. The
// browser is a script that writes Chromium's words, so the error comes from Playwright's own launch.
// first, so Playwright looks in the folder Pagestone chooses (decision 0007)
import "../../../src/engine/pdf/chromium/browsers-folder.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createChromiumEngine, describeError } from "../../../src/engine/index.ts";
import { rejectsWith } from "./trap.ts";

let folder: string;
before(() => {
  folder = mkdtempSync(join(tmpdir(), "pagestone-no-sandbox-"));
});
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/**
 * An engine whose browser is a script that writes `log` to standard error and ends, as Chromium
 * does without its sandbox, so the error comes from Playwright's own launch.
 */
function engineWithLog(log: string) {
  const executablePath = join(folder, `chromium-${String(Math.random()).slice(2)}`);
  writeFileSync(executablePath, `#!/bin/sh\necho ${JSON.stringify(log)} >&2\nexit 1\n`);
  chmodSync(executablePath, 0o755);
  return createChromiumEngine({
    launch: (profile, options) =>
      chromium.launchPersistentContext(profile, { ...options, executablePath }),
  });
}

test("fails with sandbox, links the sandbox section and gives no install hint", async () => {
  const engine = engineWithLog(
    "[FATAL:zygote_host_impl_linux.cc(132)] No usable sandbox! See the sandbox notes.",
  );
  const error = await engine.start().then(
    () => assert.fail("the browser started"),
    (reason: unknown) => reason,
  );
  await engine.close();
  // the control: Playwright replaced Chromium's log with its own words
  assert.match(String((error as Error).cause), /Chromium sandboxing failed!/);
  const problem = describeError(error);
  assert.equal(problem?.code, "browser-sandbox");
  assert.match(problem.docs ?? "", /\/concepts\/printing\/#the-sandbox$/);
  assert.match(problem.message, /user namespaces/);
  assert.doesNotMatch(problem.message, /install-browser/);
});

test("each failure of the setuid helper fails with sandbox too", async () => {
  // the phrases Chromium logged on a kernel without user namespaces, in a container under
  // no-new-privileges, without SYS_ADMIN, and without SYS_CHROOT; the rest of each line is made up
  for (const log of [
    "[FATAL:setuid_sandbox_host.cc(158)] The setuid sandbox is not running as root. Common causes: PR_SET_NO_NEW_PRIVS",
    "Failed to move to new namespace: PID namespaces supported, Network namespace supported, but failed: errno = Operation not permitted",
    "[FATAL:zygote_host_impl_linux.cc(198)] Cannot chroot into /proc/ directory",
  ]) {
    const engine = engineWithLog(log);
    await rejectsWith(engine.start(), "browser-sandbox");
    await engine.close();
  }
});

test("any other failure to start stays launch, and links the printing page", async () => {
  const engine = engineWithLog("[FATAL:gpu_init.cc(1)] Something else went wrong.");
  const error = await engine.start().then(
    () => assert.fail("the browser started"),
    (reason: unknown) => reason,
  );
  await engine.close();
  const problem = describeError(error);
  assert.equal(problem?.code, "browser-launch");
  assert.match(problem.docs ?? "", /\/concepts\/printing\/$/);
});

test("a missing system library stays launch, is named, and links the list of libraries", async () => {
  for (const library of ["libnspr4.so", "libatk-1.0.so.0"]) {
    // the words of Linux's dynamic loader, as on Debian slim without the browser's libraries
    const engine = engineWithLog(
      `/home/me/.cache/pagestone/browsers/chromium_headless_shell-1/chrome-headless-shell: error while loading shared libraries: ${library}: cannot open shared object file: No such file or directory`,
    );
    const error = await engine.start().then(
      () => assert.fail("the browser started"),
      (reason: unknown) => reason,
    );
    await engine.close();
    const problem = describeError(error);
    assert.equal(problem?.code, "browser-launch");
    assert.ok(problem.message.includes(` ${library} `), problem.message);
    assert.match(problem.docs ?? "", /\/reference\/cli\/#libraries-on-linux$/);
  }
});
