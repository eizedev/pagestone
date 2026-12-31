// Where the jobs keep their PDFs, what a stop does to them, and who sees a job (#32). A second
// owner is tested on the jobs themselves, without sign-in; test/server/auth.test.ts signs in.
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { settingsWith } from "../../src/engine/index.ts";
import { Jobs, type JobsOptions } from "../../src/server/jobs/jobs.ts";
import { folderStart } from "../../src/engine/util/process-folders.ts";
import { FolderStore, type JobRecord } from "../../src/server/jobs/store.ts";
import { startServer } from "../../src/server/index.ts";
import { fakeEngine, freePort, invoice, rendererOf, started } from "./helpers.ts";
import { waitFor } from "../wait.ts";
import { create, holdPrints, until, type Status } from "./jobs-helpers.ts";

test("the PDFs are readable by the server's user only, and an operator's folder keeps its other files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const left = join(dir, "AAAAAAAAAAAAAAAAAAAAAA.pdf");
  const other = join(dir, "keep.txt");
  writeFileSync(left, "old");
  writeFileSync(other, "mine");
  const running = await started({ PAGESTONE_JOBS_DIR: dir });
  try {
    assert.ok(!existsSync(left), "a job file of an earlier process is removed at the start");
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    if (process.platform !== "win32") {
      assert.equal(statSync(dir).mode & 0o777, 0o700);
      assert.equal(statSync(join(dir, `${id}.pdf`)).mode & 0o777, 0o600);
    }
  } finally {
    await running.server.close();
  }
  assert.deepEqual(readdirSync(dir), ["keep.txt"], "the stop removes the PDFs, nothing else");
  rmSync(dir, { recursive: true, force: true });
});

test("a store without jobs.dir makes a folder of its own and removes it at the stop", async () => {
  const store = await FolderStore.open();
  const other = await FolderStore.open();
  try {
    assert.notEqual(store.dir, other.dir);
    if (process.platform !== "win32") assert.equal(statSync(store.dir).mode & 0o777, 0o700);
  } finally {
    await store.close();
    await other.close();
  }
  assert.ok(!existsSync(store.dir));
});

test("a store without jobs.dir removes the folders of servers that were killed", async () => {
  const temp = mkdtempSync(join(tmpdir(), "pagestone-jobs-left-"));
  const saved = process.env.TMPDIR;
  // os.tmpdir() reads TMPDIR on every call
  process.env.TMPDIR = temp;
  try {
    // a process that opens a store, leaves a PDF in its folder, says the folder and is killed
    const storeModule = new URL("../../src/server/jobs/store.ts", import.meta.url).href;
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { FolderStore } = await import(${JSON.stringify(storeModule)});
        const { writeFileSync } = await import("node:fs");
        const store = await FolderStore.open();
        writeFileSync(store.dir + "/AAAAAAAAAAAAAAAAAAAAAA.pdf", "a PDF");
        console.log(store.dir);
        setInterval(() => {}, 1000);`,
      ],
      { env: { ...process.env, TMPDIR: temp }, stdio: ["ignore", "pipe", "inherit"] },
    );
    const [said] = (await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => assert.fail("the process ended before it opened a store")),
    ])) as [Buffer];
    const killed = said.toString().trim();
    child.kill("SIGKILL");
    await once(child, "exit");
    // the control: the killed server left its folder with the PDF
    assert.deepEqual(readdirSync(killed), ["AAAAAAAAAAAAAAAAAAAAAA.pdf"]);
    // the folder of a server that runs, the parent of this test, stays; this test's own process
    // id would not do, as a folder with it that this process did not make is left behind
    const running = join(temp, `${folderStart("report-jobs")}${String(process.ppid)}-AbCdEf`);
    mkdirSync(running);

    const store = await FolderStore.open();
    try {
      assert.ok(!existsSync(killed));
      assert.ok(existsSync(running));
    } finally {
      await store.close();
    }
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a stop cancels the jobs that wait or run", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  await create(running);
  await held.printing();
  await running.server.close();
  assert.ok(held.aborted());
});

/** Jobs of their own, with a store in a new folder, for what the routes cannot show yet. */
async function ownJobs(
  told: Pick<JobsOptions, "onFinished" | "onRemoved" | "now"> = {},
  values: Record<string, number> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const settings = settingsWith(values);
  const jobs = new Jobs({
    store: await FolderStore.open(dir),
    settings: settings.jobs,
    renderer: rendererOf(settings),
    ...told,
  });
  const close = async () => {
    await jobs.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { jobs, close };
}

const sent = () => ({
  request: invoice(),
  contents: new Map<string, Uint8Array>(),
  settings: settingsWith(),
});

test("another owner's job answers as one that does not exist", async () => {
  // the jobs take the owner from the routes, which test/server/auth.test.ts covers with sign-in
  const { jobs, close } = await ownJobs();
  try {
    const record = await jobs.create("alice", sent());
    assert.equal((await jobs.get("alice", record.id)).id, record.id);
    for (const call of [
      () => jobs.get("bob", record.id),
      () => jobs.result("bob", record.id),
      () => jobs.cancel("bob", record.id),
    ]) {
      await assert.rejects(call, (error: { problem?: { status: number; code: string } }) => {
        assert.equal(error.problem?.status, 404);
        assert.equal(error.problem.code, "job-not-found");
        return true;
      });
    }
  } finally {
    await close();
  }
});

test("each finished job is told once, where its webhook starts", async () => {
  const told: JobRecord[] = [];
  const { jobs, close } = await ownJobs({ onFinished: (record) => told.push(record) });
  try {
    const record = await jobs.create("alice", sent());
    await waitFor("the job finished", () => told.length > 0);
    assert.deepEqual(
      told.map(({ id, state }) => [id, state]),
      [[record.id, "succeeded"]],
    );
  } finally {
    await close();
  }
});

test("a job removed or expired is told, so its webhook stops with it", async () => {
  const finished: string[] = [];
  const removed: string[] = [];
  const bothFinished = Promise.withResolvers<undefined>();
  // the jobs' clock moves only where the test says, so no job expires while the other renders
  let now = Date.now();
  const { jobs, close } = await ownJobs(
    {
      onFinished: (record) => {
        finished.push(record.id);
        if (finished.length === 2) bothFinished.resolve(undefined);
      },
      onRemoved: (id) => removed.push(id),
      now: () => now,
    },
    { "jobs.ttlMs": 200 },
  );
  try {
    const deleted = await jobs.create("alice", sent());
    const expiring = await jobs.create("alice", sent());
    await bothFinished.promise;
    await jobs.cancel("alice", deleted.id);
    assert.deepEqual(removed, [deleted.id]);
    now += 200;
    // two sweeps at once, as the sweeper's timer and a new job's own sweep can meet
    await Promise.all([jobs.sweep(), jobs.sweep()]);
    assert.deepEqual(removed, [deleted.id, expiring.id]);
  } finally {
    await close();
  }
});

test("a jobs.dir the server cannot use stops the start with exit code 1", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const file = join(dir, "a-file");
  writeFileSync(file, "");
  let stderr = "";
  const engine = fakeEngine();
  try {
    const code = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort(), PAGESTONE_JOBS_DIR: file },
      stderr: { write: (text: string) => (stderr += text) },
      engine,
    });
    assert.equal(code, 1);
    const line = JSON.parse(stderr) as { level: string; event: string; msg: string };
    assert.deepEqual([line.level, line.event], ["error", "error"]);
    assert.match(line.msg, /^The server cannot use the folder of jobs\.dir: E[A-Z]+\.$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a PDF that fails to reach its place leaves no part of it behind", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const store = await FolderStore.open(dir);
  try {
    // a folder where the PDF belongs: the part is written whole, but cannot be renamed into place
    mkdirSync(join(dir, "AAAAAAAAAAAAAAAAAAAAAA.pdf"));
    await assert.rejects(store.putResult("AAAAAAAAAAAAAAAAAAAAAA", new Uint8Array(1024)));
    assert.deepEqual(readdirSync(dir), ["AAAAAAAAAAAAAAAAAAAAAA.pdf"]);
  } finally {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an operator's folder that exists keeps its mode, and one others may enter is refused", async () => {
  if (process.platform === "win32") return;
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  try {
    chmodSync(dir, 0o750);
    let stderr = "";
    const code = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort(), PAGESTONE_JOBS_DIR: dir },
      stderr: { write: (text: string) => (stderr += text) },
      engine: fakeEngine(),
    });
    assert.equal(code, 1);
    assert.match(stderr, /may be entered by others than its owner; give it mode 0700/);
    assert.equal(statSync(dir).mode & 0o777, 0o750);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a second server on the same folder that cannot listen leaves the first one's PDFs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const first = await started({ PAGESTONE_JOBS_DIR: dir });
  try {
    const { id } = (await (await create(first)).json()) as Status;
    await until(first, id, "succeeded");
    const code = await startServer({
      env: { PAGESTONE_SERVER_PORT: new URL(first.server.url).port, PAGESTONE_JOBS_DIR: dir },
      stderr: { write: () => true },
      engine: fakeEngine(),
    });
    assert.equal(code, 1);
    assert.ok(existsSync(join(dir, `${id}.pdf`)));
  } finally {
    await first.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("jobs created at once still keep jobs.maxPerOwner", async () => {
  const { jobs, close } = await ownJobs(undefined, { "jobs.maxPerOwner": 2 });
  try {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => jobs.create("alice", sent())),
    );
    assert.deepEqual(results.map(({ status }) => status).sort(), [
      "fulfilled",
      "fulfilled",
      "rejected",
      "rejected",
      "rejected",
      "rejected",
    ]);
  } finally {
    await close();
  }
});

test("jobs that are closed take no new job", async () => {
  const { jobs, close } = await ownJobs();
  await close();
  await assert.rejects(jobs.create("alice", sent()), (error: { problem?: { code: string } }) => {
    assert.equal(error.problem?.code, "server-stopping");
    return true;
  });
});
