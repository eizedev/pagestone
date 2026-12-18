// The browser's folder: a browser started by a process that was killed leaves its folder in the
// temporary folder, and the next start removes it. A browser that does not start removes its own,
// and one that closes or crashes has none left once close() resolves. A folder that may still be in use, or
// that is not the engine's, stays. The test runs in a temporary folder of its own, as
// clean-up.test.ts; each test counts only the folders it made.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { createChromiumEngine } from "../../../src/engine/index.ts";
import {
  folderStart,
  removeLeftFolders,
} from "../../../src/engine/pdf/chromium/browser-folders.ts";
import { launchInto, rejectsWith, startTrap, type Trap } from "./trap.ts";

// before any browser starts: os.tmpdir() reads TMPDIR on every call
const temp = mkdtempSync(join(tmpdir(), "pagestone-browser-folders-"));
process.env.TMPDIR = temp;

const engineModule = new URL("../../../src/engine/index.ts", import.meta.url).href;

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

/** A folder named as the engine names a browser's folder, for `pid` on `host`. */
const folderOf = (pid: number, host?: string) =>
  join(temp, `${folderStart(host)}${String(pid)}-AbCdEf`);

test("the folder of a browser whose Node.js was killed is removed at the next start", async () => {
  // a process that starts the engine's browser and is then killed, as the memory killer would
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { createChromiumEngine } = await import(${JSON.stringify(engineModule)});
      await createChromiumEngine().start();
      console.log("started");
      setInterval(() => {}, 1000);`,
    ],
    { env: { ...process.env, TMPDIR: temp }, stdio: ["ignore", "pipe", "inherit"] },
  );
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => assert.fail("the process ended before its browser started")),
  ]);
  child.kill("SIGKILL");
  await once(child, "exit");
  // the control: the killed process left its browser's files behind
  assert.ok(readdirSync(temp).length > 0);

  const engine = createChromiumEngine({ launch: launchInto(trap) });
  await engine.start();
  assert.equal(readdirSync(temp).length, 1);
  await engine.close();
  assert.deepEqual(readdirSync(temp), []);
});

test("a browser's folder is gone once close() resolves, also after Chromium wrote while it ended", async () => {
  const ours = `${folderStart()}${String(process.pid)}-`;
  const before = readdirSync(temp);
  const written: string[] = [];
  const engine = createChromiumEngine({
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

test("a crashed browser's folder is gone once close() resolves", async () => {
  const ours = `${folderStart()}${String(process.pid)}-`;
  const before = readdirSync(temp);
  const launched: Browser[] = [];
  const engine = createChromiumEngine({ launch: launchInto(trap, launched) });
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
  const engine = createChromiumEngine({
    // as a browser that created its profile, wrote into it and then failed
    launch: (profile) => {
      mkdirSync(profile);
      writeFileSync(join(profile, "Local State"), "{}");
      profiles.push(profile);
      return Promise.reject(new Error("no browser here"));
    },
  });
  await rejectsWith(engine.start(), "launch");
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
    // a process that runs, and this one
    folderOf(process.ppid),
    folderOf(process.pid),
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
  const removed = folderOf(await endedProcess());
  mkdirSync(join(removed, "profile"), { recursive: true });

  await removeLeftFolders();
  const left = readdirSync(temp).filter((name) => !before.includes(name));
  assert.ok(!left.includes(removed.slice(temp.length + 1)));
  assert.equal(left.length, kept.length + 3);
});
