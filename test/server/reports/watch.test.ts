// What a server does with its uploaded reports beside the requests: when it takes any, what its log
// says of the folder, and that trouble with one report or the whole folder stops nothing else
// (docs/concepts/uploaded-reports.md#the-folder).
import assert from "node:assert/strict";
import { chmodSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { NAMED } from "../../engine/reports/own.ts";
import { QUARTERLY, templateFolder } from "../../engine/templates/own.ts";
import { waitFor } from "../../wait.ts";
import { linesOf } from "../helpers.ts";
import { said, titled, uploading, type Uploading } from "./own.ts";

const named = (report: string) => ({ ...NAMED, report });

/** The files below the storage folder whose name matches `pattern`. */
const filesOf = ({ storage }: Uploading, pattern: RegExp) =>
  readdirSync(storage, { recursive: true, encoding: "utf8" })
    .filter((file) => pattern.test(file))
    .map((file) => join(storage, file));

/** The names of the files that hold a version (state.ts). */
const CONTENT = /\/c-[^/]+\.json$/;

const eventOf = (server: Uploading, event: string) =>
  waitFor(`the event ${event}`, () => linesOf(server).find((line) => line.event === event));

suite("when a server takes uploads", () => {
  test("not without storage.dir: its routes are those of a server without uploads", async (t) => {
    const { as, ...server } = await uploading(t, { PAGESTONE_STORAGE_DIR: "" });
    assert.deepEqual(await said(as("alice", "POST", "/v1/reports?name=a", titled("1"))), [
      405,
      "method-not-allowed",
    ]);
    const read = await as("alice", "GET", "/v1/reports/a");
    assert.equal(read.status, 404);
    const { detail, hint } = (await read.json()) as { detail: string; hint: string };
    assert.match(detail, /takes no uploaded reports/);
    assert.match(hint, /storage\.dir.*uploads_off/);
    assert.deepEqual(await said(as("dave", "GET", "/v1/reports")), [200, { reports: [] }]);
    const line = linesOf(server).find(({ event }) => event === "uploads_off");
    assert.equal(line?.level, "warn");
  });

  test("off keeps every report readable and lets nobody change one", async (t) => {
    const first = await uploading(t);
    await first.as("alice", "POST", "/v1/reports?name=a", titled("1"));
    const { as } = await first.again({ PAGESTONE_REPORTS_UPLOADS: "off" });
    assert.equal((await as("alice", "POST", "/v1/render", named("a"))).status, 200);
    const off = [403, "report-uploads-off"];
    assert.deepEqual(await said(as("alice", "POST", "/v1/reports?name=b", titled("1"))), off);
    assert.deepEqual(await said(as("alice", "PUT", "/v1/reports/a", titled("2"))), off);
    assert.deepEqual(await said(as("alice", "DELETE", "/v1/reports/a")), off);
  });
});

test("a damaged report stops only itself, and the log names it at the start", async (t) => {
  const first = await uploading(t);
  await first.as("alice", "POST", "/v1/reports?name=good", titled("1"));
  const good = new Set(filesOf(first, CONTENT));
  await first.as("alice", "POST", "/v1/reports?name=bad", titled("2"));
  const bad = filesOf(first, CONTENT).filter((file) => !good.has(file));
  assert.equal(bad.length, 1);
  writeFileSync(bad[0] ?? "", "{");
  const server = await first.again();
  const line = await eventOf(server, "report_broken");
  assert.equal(line.report, "bad");
  assert.equal((await server.as("alice", "POST", "/v1/render", named("good"))).status, 200);
  const print = await server.as("alice", "POST", "/v1/render", named("bad"));
  const { errors } = (await print.json()) as { errors: { path: string; code: string }[] };
  assert.deepEqual(
    errors.map(({ path, code }) => [path, code]),
    [["/report", "report-broken"]],
  );
  assert.equal((await server.as("alice", "PUT", "/v1/reports/bad", titled("3"))).status, 200);
  assert.equal((await server.as("alice", "POST", "/v1/render", named("bad"))).status, 200);
});

test("the list says that a report is broken to its owner and who manages reports only", async (t) => {
  const first = await uploading(t);
  const templates = templateFolder({ quarterly: QUARTERLY });
  t.after(templates.remove);
  const offering = await first.again({ PAGESTONE_TEMPLATES_DIR: templates.dir });
  const report = { ...titled("1"), template: "quarterly" };
  await offering.as("alice", "POST", "/v1/reports?name=shared&shared=true", report);
  await offering.as("alice", "POST", "/v1/reports?name=secret", report);
  const listOf = async (server: Uploading, person: "alice" | "bob" | "carol") => {
    const [, list] = await said(server.as(person, "GET", "/v1/reports"));
    type Entry = { name: string; broken?: string };
    const { reports, private: hidden = [] } = list as { reports: Entry[]; private?: Entry[] };
    return Object.fromEntries([...reports, ...hidden].map(({ name, broken }) => [name, broken]));
  };
  assert.deepEqual(await listOf(offering, "alice"), { shared: undefined, secret: undefined });
  const server = await offering.again({ PAGESTONE_TEMPLATES_DIR: "" });
  const why = /^At \/template: No template of this name\./;
  const alices = await waitFor("both marks", async () => {
    const list = await listOf(server, "alice");
    return list.shared !== undefined && list.secret !== undefined ? list : undefined;
  });
  assert.match(alices.shared ?? "", why);
  assert.match(alices.secret ?? "", why);
  const carols = await listOf(server, "carol");
  assert.match(carols.shared ?? "", why);
  // of a private one, only that it does not print
  assert.match(carols.secret ?? "", /^It does not print\./);
  assert.deepEqual(await listOf(server, "bob"), { shared: undefined });
  await server.as("alice", "PUT", "/v1/reports/shared", titled("2"));
  assert.equal((await listOf(server, "alice")).shared, undefined);
});

test("a folder that goes away stops the uploads only, and is never made again", async (t) => {
  const first = await uploading(t);
  writeFileSync(join(first.folder, "sla.json"), JSON.stringify(titled("Operator's")));
  const server = await first.again();
  const { as, storage } = server;
  await as("alice", "POST", "/v1/reports?name=a", titled("1"));
  renameSync(storage, `${storage}-away`);
  const gone = [503, "report-uploads-unavailable"];
  assert.deepEqual(await said(as("alice", "POST", "/v1/render", named("a"))), gone);
  assert.deepEqual(await said(as("alice", "POST", "/v1/reports?name=b", titled("1"))), gone);
  assert.equal((await as("alice", "POST", "/v1/render", named("sla"))).status, 200);
  const [, list] = await said(as("alice", "GET", "/v1/reports"));
  const { reports, incomplete } = list as { reports: { name: string }[]; incomplete?: true };
  assert.deepEqual([reports.map(({ name }) => name), incomplete], [["sla"], true]);
  await eventOf(server, "uploads_unavailable");
  rmSync(`${storage}-away`, { recursive: true });
});

test("a folder nobody can write to still prints, and says why it takes nothing", async (t) => {
  if (process.getuid?.() === 0) {
    t.skip("root may write everywhere");
    return;
  }
  const first = await uploading(t);
  await first.as("alice", "POST", "/v1/reports?name=a", titled("1"));
  await first.server.close();
  const closed = [first.storage, ...filesOf(first, /./)];
  for (const path of closed) chmodSync(path, 0o500);
  const server = await first.again();
  assert.equal((await server.as("alice", "POST", "/v1/render", named("a"))).status, 200);
  const upload = server.as("alice", "PUT", "/v1/reports/a", titled("2"));
  assert.deepEqual(await said(upload), [503, "report-uploads-unavailable"]);
  await eventOf(server, "uploads_unavailable");
  for (const path of closed) chmodSync(path, 0o700);
});

test("a full store says so, and what is there stays", async (t) => {
  const { as } = await uploading(t, { PAGESTONE_REPORTS_MAX_STORED: "1" });
  await as("alice", "POST", "/v1/reports?name=a", titled("1"));
  const upload = as("alice", "POST", "/v1/reports?name=b", titled("1"));
  assert.deepEqual(await said(upload), [503, "reports-store-full"]);
  assert.equal((await as("alice", "POST", "/v1/render", named("a"))).status, 200);
});

test("two servers on one folder see each other's reports at once", async (t) => {
  const first = await uploading(t);
  const second = await first.beside();
  await first.as("alice", "POST", "/v1/reports?name=a&shared=true", titled("1"));
  assert.equal((await second.as("bob", "POST", "/v1/render", named("a"))).status, 200);
  await second.as("alice", "PATCH", "/v1/reports/a", { shared: false });
  assert.equal((await first.as("bob", "POST", "/v1/render", named("a"))).status, 422);
});

test("the log names a report the operator's folder has too", async (t) => {
  const first = await uploading(t);
  await first.as("alice", "POST", "/v1/reports?name=sla&shared=true", titled("1"));
  writeFileSync(join(first.folder, "sla.json"), JSON.stringify(titled("Operator's")));
  const line = await eventOf(await first.again(), "report_in_both");
  assert.deepEqual([line.report, line.owner], ["sla", "alice"]);
});

test("a report whose newest state is damaged never prints an older version for it", async (t) => {
  const { as, storage } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=a", titled("First"));
  await as("alice", "PUT", "/v1/reports/a", titled("Second"));
  writeFileSync(join(storage, "uploaded-reports", "r~a~", "000002.json"), "{");
  const prints = async () => (await as("alice", "POST", "/v1/render", named("a"))).status;
  assert.deepEqual(await said(as("alice", "PATCH", "/v1/reports/a", { shared: false })), [
    422,
    "request-invalid",
  ]);
  assert.equal(await prints(), 422);
  assert.equal((await as("alice", "DELETE", "/v1/reports/a")).status, 204);
  assert.equal((await as("alice", "POST", "/v1/trash/reports/a/restore")).status, 200);
  assert.equal(await prints(), 422);
  assert.equal((await as("alice", "POST", "/v1/reports/a/versions/1/restore")).status, 200);
  assert.equal(await prints(), 200);
});
