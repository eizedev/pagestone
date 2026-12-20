// The browser's folder: a browser started by a process that was killed leaves its folder in the
// temporary folder, and the next start removes it. A browser that does not start removes its own,
// and one that closes or crashes has none left once close() resolves. A folder that may still be in use, or
// that is not the engine's, stays. The test runs in a temporary folder of its own, as
// clean-up.test.ts; each test counts only the folders it made. A browser whose Node.js was killed
// ends on its own, and may write into its folder as it ends, for seconds on a busy machine: a test
// that counts on the next start kills it too, and waits until it has ended.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { platform, tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import {
  folderStart as startOf,
  removeLeftFolders,
} from "../../../src/engine/util/process-folders.ts";
import { launchInto, rejectsWith, startTrap, testEngine, type Trap } from "./trap.ts";

/** The start of the names of a host's browser folders. */
const folderStart = (host?: string) => startOf("print-browser", host);

// before any browser starts: os.tmpdir() reads TMPDIR on every call
const temp = mkdtempSync(join(tmpdir(), "pagestone-browser-folders-"));
process.env.TMPDIR = temp;

const engineModule = new URL("../../../src/engine/index.ts", import.meta.url).href;
const playwrightModule = import.meta.resolve("playwright-core");

let trap: Trap;
before(async () => {
  trap = await startTrap();
});
after(async () => {
  await trap.close();
  rmSync(temp, { recursive: true, force: true });
});

/** The process id of a process that has ended. */
async function endedProcess(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""]);
  await once(child, "exit");
  assert.ok(child.pid !== undefined);
  return child.pid;
}

/**
 * Waits until no process of the process group `group` runs. Playwright starts Chromium in a group
 * of its own, which Chromium's processes share, so the group's id is the browser's process id.
 * An ended process counts until it is reaped: in a container without an init that reaps orphans,
 * this waits until its deadline. macOS can answer EPERM, not ESRCH, while the group's last
 * processes end, so EPERM counts as still running too. EPERM would also mean a group of another
 * user, which this test cannot meet: the group is its own child's browser.
 */
async function groupEnded(group: number): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      process.kill(-group, 0);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === "ESRCH") return;
      if (code !== "EPERM") throw error;
    }
    if (Date.now() > deadline) assert.fail(`the processes of group ${String(group)} still run`);
    await sleep(50);
  }
}

/** A folder named as the engine names a browser's folder, for `pid` on `host`. */
const folderOf = (pid: number, host?: string) =>
  join(temp, `${folderStart(host)}${String(pid)}-AbCdEf`);

test("the folder of a browser whose Node.js was killed is removed at the next start", async () => {
  // a process that starts the engine's browser, says the browser's process id and is then killed
  // with its browser, as a container's memory limit or stop kills all of its processes
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { chromium } = await import(${JSON.stringify(playwrightModule)});
      const { createChromiumEngine } = await import(${JSON.stringify(engineModule)});
      let browserId;
      await createChromiumEngine({
        launch: async (profile, options) => {
          const context = await chromium.launchPersistentContext(profile, options);
          const session = await context.browser().newBrowserCDPSession();
          const { processInfo } = await session.send("SystemInfo.getProcessInfo");
          await session.detach();
          browserId = processInfo.find((info) => info.type === "browser").id;
          return context;
        },
      }).start();
      console.log(browserId);
      setInterval(() => {}, 1000);`,
    ],
    { env: { ...process.env, TMPDIR: temp }, stdio: ["ignore", "pipe", "inherit"] },
  );
  const [said] = (await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => assert.fail("the process ended before its browser started")),
  ])) as [Buffer];
  const browserId = Number(said.toString());
  // never 1 or less: a kill of group -1 would reach every process of the user
  assert.ok(Number.isInteger(browserId) && browserId > 1);
  child.kill("SIGKILL");
  await once(child, "exit");
  try {
    process.kill(-browserId, "SIGKILL");
  } catch (error) {
    // the browser has ended already, or is ending (groupEnded)
    const { code } = error as NodeJS.ErrnoException;
    if (code !== "ESRCH" && code !== "EPERM") throw error;
  }
  await groupEnded(browserId);
  // the control: the killed process left its browser's files behind
  assert.ok(readdirSync(temp).length > 0);

  const engine = testEngine({ launch: launchInto(trap) });
  await engine.start();
  // only this process's browser folder is left, named so a failure shows what else stayed
  const ours = `${folderStart()}${String(process.pid)}-`;
  assert.deepEqual(
    readdirSync(temp).map((name) => (name.startsWith(ours) ? "ours" : name)),
    ["ours"],
  );
  await engine.close();
  assert.deepEqual(readdirSync(temp), []);
});

test("a browser's folder is gone once close() resolves, also after Chromium wrote while it ended", async () => {
  const ours = `${folderStart()}${String(process.pid)}-`;
  const before = readdirSync(temp);
  const written: string[] = [];
  const engine = testEngine({
    launch: async (profile, options) => {
      const context = await launchInto(trap)(profile, options);
      const browser = context.browser();
      assert.ok(browser !== null);
      const close = browser.close.bind(browser);
      // as Chromium's processes that write into the profile as they end, after its close event
      browser.close = async (closing) => {
        await close(closing);
        mkdirSync(join(profile, "Default"), { recursive: true });
        writeFileSync(join(profile, "Default", "Preferences"), "{}");
        written.push(profile);
      };
      return context;
    },
  });
  await engine.start();
  await engine.close();
  // the control: the profile was written after the browser closed
  assert.equal(written.length, 1);
  assert.deepEqual(
    readdirSync(temp).filter((name) => name.startsWith(ours) && !before.includes(name)),
    [],
  );
});

test("Chromium keeps its temporary files in its browser's folder", async () => {
  const given: (string | undefined)[] = [];
  const launched: Browser[] = [];
  const engine = testEngine({
    launch: async (profile, options) => {
      const tmp = options.env?.TMPDIR;
      given.push(tmp === undefined ? undefined : relative(dirname(profile), tmp));
      return launchInto(trap, launched)(profile, options);
    },
  });
  await engine.start();
  try {
    // a folder of its own beside the profile, removed with it
    assert.deepEqual(given, ["temp"]);
    const [browser] = launched;
    assert.ok(browser);
    if (platform() === "linux") {
      // what the running browser got, read from its environment
      const session = await browser.newBrowserCDPSession();
      const { processInfo } = await session.send("SystemInfo.getProcessInfo");
      await session.detach();
      const id = processInfo.find((info) => info.type === "browser")?.id;
      const env = readFileSync(`/proc/${String(id)}/environ`, "utf8").split("\0");
      const tmp = env.find((entry) => entry.startsWith("TMPDIR="))?.slice("TMPDIR=".length);
      assert.equal(tmp === undefined ? undefined : basename(tmp), "temp");
    }
  } finally {
    await engine.close();
  }
});

test("a crashed browser's folder is gone once close() resolves", async () => {
  const ours = `${folderStart()}${String(process.pid)}-`;
  const before = readdirSync(temp);
  const launched: Browser[] = [];
  const engine = testEngine({ launch: launchInto(trap, launched) });
  await engine.start();
  const [browser] = launched;
  assert.ok(browser);
  const session = await browser.newBrowserCDPSession();
  void session.send("Browser.crash").catch(() => undefined);
  await new Promise<void>((resolve) => {
    browser.once("disconnected", () => {
      resolve();
    });
  });
  await engine.close();
  assert.deepEqual(
    readdirSync(temp).filter((name) => name.startsWith(ours) && !before.includes(name)),
    [],
  );
});

test("a browser that does not start leaves no folder", async () => {
  const ours = `${folderStart()}${String(process.pid)}-`;
  const before = readdirSync(temp);
  const profiles: string[] = [];
  const engine = testEngine({
    // as a browser that created its profile, wrote into it and then failed
    launch: (profile) => {
      mkdirSync(profile);
      writeFileSync(join(profile, "Local State"), "{}");
      profiles.push(profile);
      return Promise.reject(new Error("no browser here"));
    },
  });
  await rejectsWith(engine.start(), "browser-launch");
  await engine.close();
  // the control: the launcher wrote its profile in a folder of this process
  assert.equal(profiles.length, 1);
  assert.ok(profiles[0]?.startsWith(join(temp, ours)));
  assert.deepEqual(
    readdirSync(temp).filter((name) => name.startsWith(ours) && !before.includes(name)),
    [],
  );
});

test("a folder that may be in use, or is not the engine's, stays", async () => {
  const before = readdirSync(temp);
  const dead = await endedProcess();
  const kept = [
    // a process that runs
    folderOf(process.ppid),
    // a process of another host that shares the temporary folder
    folderOf(dead, "another.host"),
    // another program's folder
    join(temp, `other-${String(dead)}-AbCdEf`),
  ];
  for (const folder of kept) mkdirSync(folder);
  // a file and a link with the name of a browser's folder, the link to a folder that must stay
  writeFileSync(folderOf(dead), "");
  const target = join(temp, "target");
  mkdirSync(target);
  symlinkSync(target, `${folderOf(dead)}-link`);
  const removed = [
    folderOf(await endedProcess()),
    // this process's id, but not made by it: as a restarted container's process 1 finds the folder
    // of the one before it
    folderOf(process.pid),
  ];
  for (const folder of removed) mkdirSync(join(folder, "profile"), { recursive: true });

  await removeLeftFolders("print-browser");
  const left = readdirSync(temp).filter((name) => !before.includes(name));
  for (const folder of removed) assert.ok(!left.includes(folder.slice(temp.length + 1)), folder);
  assert.equal(left.length, kept.length + 3);
});
