// A running server takes over changes in templates.dir and reports.dir (docs/concepts/folders.md):
// when it does, what the log says, and that a render or a job that began goes on as it began. What
// each kind of change gives: test/engine/settings/reload.test.ts.
import assert from "node:assert/strict";
import { chmodSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadSettings, settingsFromObject } from "../../src/engine/index.ts";
import { Folders } from "../../src/server/folders.ts";
import { createLog } from "../../src/server/log.ts";
import { monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { waitFor } from "../wait.ts";
import { fakeEngine, FAKE_PDF, invoice, linesOf, postJson, started } from "./helpers.ts";

const titled = (title: string) => {
  const description = monthly();
  return { ...description, report: { ...description.report, title } };
};

/** The folders of a test, removed after it. */
function made(t: TestContext) {
  const templates = templateFolder({ quarterly: QUARTERLY });
  const reports = reportFolder({ "sla.json": titled("First"), "other.json": titled("Other") });
  t.after(() => {
    templates.remove();
    reports.remove();
  });
  const write = (file: string, content: unknown) => {
    const text = typeof content === "string" ? content : JSON.stringify(content);
    writeFileSync(join(reports.dir, file), text);
  };
  return { templates: templates.dir, reports: reports.dir, write };
}

/** The folders as a server holds them, looked at only when the test says so. */
async function held(t: TestContext) {
  const dirs = made(t);
  const layer = { templates: { dir: dirs.templates }, reports: { dir: dirs.reports } };
  const loaded = await loadSettings([settingsFromObject(layer, "the test")]);
  assert.ok("settings" in loaded);
  const out = { stderr: "" };
  const stream = { write: (text: string) => (out.stderr += text) };
  const folders = new Folders(
    loaded.settings,
    createLog({ level: "error", format: "json" }, stream),
  );
  // the two looks after the start
  await folders.look();
  await folders.look();
  assert.equal(folders.settings.reports.stored?.sla, loaded.settings.reports.stored?.sla);
  assert.equal(out.stderr, "");
  return {
    ...dirs,
    folders,
    title: () => folders.settings.reports.stored?.sla?.description.report.title,
    /** The lines written since the last call, each as its event and message. */
    said: () => {
      const lines = linesOf(out).map(({ event, msg }) => `${String(event)}: ${String(msg)}`);
      out.stderr = "";
      return lines;
    },
  };
}

test("takes a change over when two looks see the same, and says what it was", async (t) => {
  const { folders, title, said, write, reports } = await held(t);
  write("sla.json", titled("Second"));
  write("new.json", titled("New"));
  rmSync(join(reports, "other.json"));
  await folders.look();
  assert.equal(title(), "First");
  assert.deepEqual(said(), []);
  await folders.look();
  assert.equal(title(), "Second");
  assert.deepEqual(said(), [
    "folders_changed: Taken over: added reports/new; changed reports/sla; removed reports/other.",
  ]);
  await folders.look();
  await folders.look();
  assert.deepEqual(said(), []);
});

test("waits while files still change, and says so once", async (t) => {
  const { folders, title, said, write } = await held(t);
  const text = JSON.stringify(titled("Second"));
  for (const part of [10, 200, 400]) {
    write("sla.json", text.slice(0, part));
    await folders.look();
  }
  assert.equal(title(), "First");
  const lines = said();
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? "", /^folders_changing: /);
  write("sla.json", text);
  await folders.look();
  await folders.look();
  assert.equal(title(), "Second");
});

test("a broken file is named once and its last good state stays; corrected, the log says so", async (t) => {
  const { folders, title, said, write } = await held(t);
  write("sla.json", "{");
  write("other.json", titled("Changed"));
  await folders.look();
  await folders.look();
  assert.equal(title(), "First");
  const [broken, changed, ...rest] = said();
  assert.match(broken ?? "", /^report_broken: reports\.dir, sla\.json: .*last good state still/);
  assert.equal(changed, "folders_changed: Taken over: changed reports/other.");
  assert.deepEqual(rest, []);
  write("new.json", titled("New"));
  await folders.look();
  await folders.look();
  assert.deepEqual(said(), ["folders_changed: Taken over: added reports/new."]);
  write("sla.json", titled("First"));
  await folders.look();
  await folders.look();
  assert.deepEqual(said(), ["folders_changed: Taken over: corrected reports/sla."]);
});

test("an empty folder and a missing one change nothing and are named once each", async (t) => {
  const { folders, title, said, reports } = await held(t);
  const away = `${reports}-away`;
  t.after(() => {
    rmSync(away, { recursive: true, force: true });
  });
  renameSync(reports, away);
  for (let i = 0; i < 4; i += 1) await folders.look();
  assert.equal(title(), "First");
  assert.deepEqual(said(), [
    "folder_untouched: reports.dir: The folder does not exist. What it held before still prints.",
  ]);
  renameSync(away, reports);
  rmSync(join(reports, "sla.json"));
  rmSync(join(reports, "other.json"));
  await folders.look();
  await folders.look();
  assert.equal(title(), "First");
  assert.deepEqual(said(), [
    "folder_untouched: reports.dir: The folder is empty. What it held before still prints. If it is meant to be empty, restart the server.",
  ]);
});

/** A server that looks every 20 ms, whose prints wait for the test where it says `hold`. */
async function running(t: TestContext, env: NodeJS.ProcessEnv = {}) {
  const dirs = made(t);
  const engine = fakeEngine();
  const printed: string[] = [];
  let release: (() => void) | undefined;
  let hold = false;
  engine.print = async (html) => {
    printed.push(html);
    if (hold) await new Promise<void>((resolve) => (release = resolve));
    return FAKE_PDF;
  };
  const server = await started(
    {
      PAGESTONE_LOG_FORMAT: "json",
      PAGESTONE_TEMPLATES_DIR: dirs.templates,
      PAGESTONE_REPORTS_DIR: dirs.reports,
      PAGESTONE_FOLDERS_RELOAD_MS: "20",
      ...env,
    },
    engine,
  );
  t.after(() => server.server.close());
  return {
    ...dirs,
    server,
    printed,
    holding: (on: boolean) => {
      hold = on;
      if (!on) release?.();
    },
    changed: (what: string) =>
      waitFor(`the server took over ${what}`, () =>
        linesOf(server).some(
          ({ event, msg }) => event === "folders_changed" && String(msg).includes(what),
        ),
      ),
  };
}

const sla = { ...NAMED, report: "sla" };

test("a running server prints with the new files, and what began goes on with the old", async (t) => {
  const { server, printed, holding, changed, write, templates } = await running(t);
  holding(true);
  // one slot: the first job prints, the second waits with its request checked
  const quarterly = { ...invoice(), template: "quarterly" };
  for (const request of [sla, sla, quarterly]) {
    const job = await postJson(server.server, "/v1/jobs", request);
    assert.equal(job.status, 202, await job.text());
  }
  await waitFor("the first job prints", () => printed.length === 1);
  write("sla.json", titled("Second"));
  writeFileSync(join(templates, "quarterly", "quarterly.css"), "h1 { color: var(--ps-new); }");
  await changed("templates/quarterly");
  await changed("reports/sla");
  holding(false);
  const jobs = await waitFor("all jobs ended", () => {
    const lines = linesOf(server).filter(({ event }) => event === "job");
    return lines.length === 3 && lines;
  });
  assert.deepEqual(
    jobs.map(({ state }) => state),
    ["succeeded", "succeeded", "succeeded"],
  );
  assert.match(printed[0] ?? "", /First/);
  assert.match(printed[1] ?? "", /First/);
  assert.doesNotMatch(printed[2] ?? "", /--ps-new/);
  for (const request of [sla, quarterly]) {
    assert.equal((await postJson(server.server, "/v1/render", request)).status, 200);
  }
  assert.match(printed[3] ?? "", /Second/);
  assert.match(printed[4] ?? "", /--ps-new/);
});

test("a removed report is unknown, and the list follows", async (t) => {
  const { server, changed, reports } = await running(t);
  rmSync(join(reports, "sla.json"));
  await changed("removed reports/sla");
  const response = await postJson(server.server, "/v1/render", sla);
  assert.equal(response.status, 422);
  assert.match(await response.text(), /report-unknown/);
  const list = (await (await fetch(new URL("/v1/reports", server.server.url))).json()) as {
    reports: { name: string }[];
  };
  assert.deepEqual(
    list.reports.map(({ name }) => name),
    ["other"],
  );
});

test("with folders.reloadMs 0 a change waits for the next start", async (t) => {
  const { server, write } = await running(t, { PAGESTONE_FOLDERS_RELOAD_MS: "0" });
  write("sla.json", titled("Second"));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(
    linesOf(server).filter(({ event }) => String(event).startsWith("folder")),
    [],
  );
});

test("deleted files count while others are left, and a restart takes an empty folder as it is", async (t) => {
  const { folders, said, reports, templates, write } = await held(t);
  const names = () => Object.keys(folders.settings.reports.stored ?? {});
  write("third.json", titled("Third"));
  await folders.look();
  await folders.look();
  said();
  rmSync(join(reports, "sla.json"));
  rmSync(join(reports, "other.json"));
  await folders.look();
  assert.ok(names().includes("sla"), "one look is not enough");
  await folders.look();
  assert.deepEqual(names(), ["third"]);
  rmSync(join(reports, "third.json"));
  await folders.look();
  await folders.look();
  assert.deepEqual(names(), ["third"]);
  const layer = { templates: { dir: templates }, reports: { dir: reports } };
  const restarted = await loadSettings([settingsFromObject(layer, "the test")]);
  assert.ok("settings" in restarted);
  assert.deepEqual(Object.keys(restarted.settings.reports.stored ?? {}), []);
});

test("with storage.dir a file that is broken after a restart prints as before", async (t) => {
  const storage = reportFolder({});
  t.after(() => {
    storage.remove();
  });
  const env = { PAGESTONE_STORAGE_DIR: join(storage.dir, "made", "by-the-server") };
  const first = await running(t, env);
  await first.server.server.close();
  const again = async (extra: NodeJS.ProcessEnv) => {
    const engine = fakeEngine();
    const server = await started(
      {
        PAGESTONE_LOG_FORMAT: "json",
        PAGESTONE_TEMPLATES_DIR: first.templates,
        PAGESTONE_REPORTS_DIR: first.reports,
        ...extra,
      },
      engine,
    );
    const response = await postJson(server.server, "/v1/render", sla);
    const other = await postJson(server.server, "/v1/render", { ...NAMED, report: "other" });
    await server.server.close();
    const broken = linesOf(server).find(({ event }) => event === "report_broken");
    return { status: response.status, other: other.status, said: String(broken?.msg) };
  };
  first.write("sla.json", "{");
  const kept = await again(env);
  assert.deepEqual([kept.status, kept.other], [200, 200]);
  assert.match(kept.said, /^reports\.dir, sla\.json: .* Its last good state still prints\.$/);
  const without = await again({});
  assert.deepEqual([without.status, without.other], [422, 200]);
});

test(
  "the log says what a folder's permissions really stop",
  // Windows has no such permission, and root enters every folder
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async (t) => {
    const { folders, said, reports } = await held(t);
    const reasons = [
      [0o000, /^folder_untouched: reports\.dir: The folder cannot be read\. What/],
      [0o400, /^folder_untouched: reports\.dir: The folder can be listed, but its files cannot/],
    ] as const;
    try {
      for (const [mode, reason] of reasons) {
        chmodSync(reports, mode);
        for (let i = 0; i < 3; i += 1) await folders.look();
        assert.match(said().join("\n"), reason);
      }
    } finally {
      chmodSync(reports, 0o755);
    }
  },
);
