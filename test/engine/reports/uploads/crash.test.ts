// The store of uploaded reports with servers of their own as processes: one that is killed in the
// middle of its work loses nothing it confirmed, and two on one folder lose no change.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { UploadStore } from "../../../../src/engine/reports/uploads/store.ts";
import { sweep } from "../../../../src/engine/reports/uploads/sweep.ts";
import { change, inFolder, LIMITS, NAME, textOf, upload } from "./own.ts";

const WRITER = fileURLToPath(new URL("writer.ts", import.meta.url));

/** A server at work on the store in `dir` (writer.ts), and what it confirmed so far. */
function writer(dir: string, who: string, versions = 0) {
  const child = spawn(process.execPath, [WRITER, dir, who, String(versions)], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => (output += text));
  const closed = once(child, "close") as Promise<[number | null, NodeJS.Signals | null]>;
  return { child, closed, confirmed: () => output.split("\n").slice(0, -1) };
}

/** The texts of all versions of the report, each read and checked, their numbers without a gap. */
async function texts(store: UploadStore): Promise<(string | undefined)[]> {
  const found = await store.find(NAME);
  assert.equal(found.unread, undefined, "the newest state is whole");
  const versions = found.report?.versions ?? [];
  assert.deepEqual(
    versions.map(({ version }) => version),
    versions.map((_, index) => index + 1),
  );
  return Promise.all(versions.map(({ version }) => textOf(store, found, version)));
}

/** Kills a server at a moment nobody chose, once it confirmed something. */
async function killed({ child, closed, confirmed }: ReturnType<typeof writer>): Promise<string[]> {
  while (confirmed().length === 0) await once(child.stdout, "data");
  await new Promise((resolve) => setTimeout(resolve, Math.random() * 40));
  child.kill("SIGKILL");
  assert.deepEqual(await closed, [null, "SIGKILL"]);
  return confirmed();
}

test("a server killed at any moment loses nothing it confirmed", async () => {
  await inFolder(async (dir) => {
    const store = await UploadStore.open(dir, LIMITS);
    await upload(store, NAME, "first");
    const confirmed = ["first"];
    for (let round = 0; round < 12; round += 1) {
      confirmed.push(...(await killed(writer(dir, `r${String(round)}`, 100_000))));
      const kept = new Set(await texts(store));
      for (const text of confirmed) assert.ok(kept.has(text), `${text} was confirmed`);
      // at most the change it was killed in counts without a confirmation, once each round
      assert.ok(kept.size <= confirmed.length + round + 1);
      await change(store, await store.find(NAME), `after ${String(round)}`, Infinity);
      confirmed.push(`after ${String(round)}`);
    }
  });
});

test("a server killed while it uploads anew, removes or sweeps leaves a whole report or none", async () => {
  await inFolder(async (dir) => {
    const store = await UploadStore.open(dir, LIMITS);
    for (let round = 0; round < 12; round += 1) {
      const said = await killed(writer(dir, "cycle"));
      const [name = "", text] = said.at(-1)?.split(" ") ?? [];
      for (const found of await store.all()) {
        assert.equal(found.unread, undefined, "every newest state is whole");
        if (found.report) assert.match((await textOf(store, found)) ?? "", /^text-/);
      }
      const { report } = await store.find(name);
      // confirmed, then at most on its way out; or removed, then at most uploaded again
      if (text !== undefined && report)
        assert.equal(await textOf(store, await store.find(name)), text);
      await sweep(store, 0, new Date());
      const removed = new Set(said.filter((line) => !line.includes(" ")));
      for (const each of removed) {
        if (each !== name) assert.equal((await store.find(each)).report, undefined);
      }
    }
    assert.equal((await upload(store, NAME, "next")).report?.versions.length, 1);
  });
});

test("two servers on one folder lose no change", async () => {
  await inFolder(async (dir) => {
    const store = await UploadStore.open(dir, LIMITS);
    await upload(store, NAME, "first");
    const servers = ["a", "b"].map((who) => writer(dir, who, 60));
    for (const { closed } of servers) assert.deepEqual(await closed, [0, null]);
    const confirmed = servers.flatMap(({ confirmed }) => confirmed());
    assert.equal(confirmed.length, 120);
    assert.deepEqual((await texts(store)).sort(), ["first", ...confirmed].sort());
  });
});
