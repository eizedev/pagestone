// A request that names a report on the server (docs/concepts/reports.md): the whole request it
// stands for, what it may not send, and what its problems name to a caller.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DataError } from "../../../src/engine/data/errors.ts";
import { listReports } from "../../../src/engine/reports/list.ts";
import type { StoredReports } from "../../../src/engine/reports/stored.ts";
import { checkRender } from "../../../src/engine/render.ts";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings } from "../../../src/engine/settings/folders.ts";
import { renderOptionsOf } from "../../../src/engine/settings/options.ts";
import type { Settings } from "../../../src/engine/settings/settings.ts";
import { CSV, LIST, monthly, NAMED, reportFolder, whole, without } from "./own.ts";

let folder: ReturnType<typeof reportFolder>;
let settings: Settings;
let reports: StoredReports;
before(async () => {
  const blocks = [{ type: "text", format: "markdown", content: "Hello." }];
  const report = { schemaVersion: 1, sections: [{ blocks }] };
  const plain = { ...without(monthly(), "data"), report };
  const pairs = monthly();
  const items = [{ label: "Class", value: "Confidential" }];
  pairs.report.sections[0]?.blocks.push({ type: "keyvalue", items } as never);
  folder = reportFolder({
    "monthly-sla.json": monthly(),
    "pairs.json": pairs,
    "plain.json": plain,
  });
  const loaded = await loadSettings([
    settingsFromObject({ reports: { dir: folder.dir } }, "the test"),
  ]);
  assert.ok("settings" in loaded, JSON.stringify(loaded));
  settings = loaded.settings;
  reports = settings.reports.stored ?? {};
});
after(() => {
  folder.remove();
});

const check = (request: unknown, namesInProblems = false) =>
  validateRequest(request, { reports, namesInProblems });

/** The errors of a request, each as its path, code, message and hint. */
function errorsOf(request: unknown, namesInProblems = false) {
  const result = check(request, namesInProblems);
  assert.ok(!result.valid, "the request passed");
  return result.errors;
}
const codes = (request: unknown) => errorsOf(request).map(({ path, code }) => [path, code]);

test("stands for the whole request, and says which report it named", () => {
  const result = check(NAMED);
  assert.ok(result.valid, JSON.stringify(result));
  assert.equal(result.report, "monthly-sla");
  assert.deepEqual(result.value, without(whole(), "$schema" as never));
  const plain = check(whole());
  assert.ok(plain.valid);
  assert.equal(plain.report, undefined);
});

test("a data set it sends says how it is written, one it leaves out is read as described", () => {
  const written = { name: "sla", format: "csv", delimiter: ";", content: "x" };
  const sent = check({ ...NAMED, data: [written] });
  assert.ok(sent.valid, JSON.stringify(sent));
  const [described] = monthly().data ?? [];
  assert.deepEqual(sent.value.data, [
    { ...written, minRows: described?.minRows, types: described?.types },
  ]);
  const json = { name: "sla", format: "json", content: "[]" };
  const other = check({ ...NAMED, data: [json] });
  assert.ok(other.valid, JSON.stringify(other));
  assert.deepEqual(other.value.data, [
    { ...json, minRows: described?.minRows, types: described?.types },
  ]);
  const left = check(without(NAMED, "data"));
  assert.ok(left.valid, JSON.stringify(left));
  assert.deepEqual(left.value.data, monthly().data);
});

test("data without its decimal mark or delimiter is read as the description says", async () => {
  const description = monthly();
  const [set] = description.data ?? [];
  Object.assign(set ?? {}, { delimiter: ";", decimal: "," });
  const own = reportFolder({ "monthly-sla.json": description });
  try {
    const loaded = await loadSettings([
      settingsFromObject({ reports: { dir: own.dir } }, "the test"),
    ]);
    assert.ok("settings" in loaded, JSON.stringify(loaded));
    const { stored } = loaded.settings.reports;
    const read = (entry: object) => {
      const data = [
        { name: "sla", format: "csv", content: "service;uptime\nWeb;1,250\n", ...entry },
      ];
      const result = validateRequest({ ...NAMED, data }, { reports: stored ?? {} });
      assert.ok(result.valid, JSON.stringify(result));
      const [first] = result.value.data ?? [];
      return [first?.delimiter, first?.decimal];
    };
    assert.deepEqual(read({}), [";", ","]);
    assert.deepEqual(read({ decimal: "." }), [";", "."]);
    // numbers as text in JSON have the same mark
    assert.deepEqual(read({ format: "json" }), [undefined, ","]);
  } finally {
    own.remove();
  }
});

test("a report sent as the text of its JSON is told so, not taken for a name", () => {
  const [error, ...more] = errorsOf({ ...whole(), report: JSON.stringify(monthly().report) });
  assert.deepEqual([error?.path, error?.code, more.length], ["/report", "type", 0]);
  assert.match(error?.message ?? "", /not a text that holds one/);
});

test("reads no more data sets for what the report decides than a request may have", () => {
  const data = Array.from({ length: 1000 }, () => ({ name: "sla", format: "csv", types: [] }));
  assert.equal(errorsOf({ ...NAMED, data }).length, 50);
});

test("refuses what the report decides, every field of it at once", () => {
  const request = {
    ...NAMED,
    template: "invoice",
    tokens: {},
    locale: {},
    data: [{ name: "sla", format: "csv", minRows: 1, types: [] }],
  };
  assert.deepEqual(codes(request), [
    ["/template", "report-field-fixed"],
    ["/tokens", "report-field-fixed"],
    ["/locale", "report-field-fixed"],
    ["/data/0/minRows", "report-field-fixed"],
    ["/data/0/types", "report-field-fixed"],
  ]);
  assert.deepEqual(codes({ ...NAMED, sections: [] }), [["/sections", "additionalProperties"]]);
  assert.ok(check({ ...NAMED, failOn: "warning" }).valid);
});

test("an unknown name points to the list and is not repeated", () => {
  assert.deepEqual(codes({ ...NAMED, report: "__proto__" }), [["/report", "pattern"]]);
  for (const name of ["monthly", "constructor"]) {
    const [error] = errorsOf({ ...NAMED, report: name }, true);
    assert.deepEqual([error?.path, error?.code], ["/report", "report-unknown"]);
    assert.match(error?.hint ?? "", /list/);
    assert.ok(!JSON.stringify(error).includes(`"${name}"`));
  }
  const none = validateRequest(NAMED);
  assert.ok(!none.valid);
  assert.equal(none.errors[0]?.code, "report-unknown");
  assert.equal(none.report, undefined);
});

test("an unknown data set lists those of the report, and is named only with the setting", () => {
  const request = { ...NAMED, data: [{ name: "customers", format: "csv" }] };
  const [error] = errorsOf(request);
  assert.deepEqual([error?.path, error?.code], ["/data/0/name", "report-data-unknown"]);
  assert.equal(error?.hint, "Use the names the report has: sla.");
  assert.ok(!error.message.includes("customers"));
  assert.match(errorsOf(request, true)[0]?.message ?? "", /Data set "customers"\./);
  const plain = { ...request, report: "plain", values: {} };
  assert.match(errorsOf(plain)[0]?.hint ?? "", /takes no data/);
});

test("a missing value and a wrong word are named, with the words there are", () => {
  const customer = "Example Ltd";
  const [missing] = errorsOf({ ...NAMED, values: { status: "met" } });
  assert.deepEqual([missing?.path, missing?.code], ["/values/customer", "value-missing"]);
  assert.match(missing?.message ?? "", /Value "customer"\./);
  // a value that picks a text says its words when it is missing too
  assert.match(errorsOf({ ...NAMED, values: { customer } })[0]?.hint ?? "", /met, missed\.$/);
  const own = { ...whole(), values: { customer } };
  assert.match(errorsOf(own)[0]?.hint ?? "", /`texts` has a text for, written the same\.$/);
  const [word] = errorsOf({ ...NAMED, values: { customer, status: "SECRET-WORD" } });
  assert.equal(word?.code, "text-choice-missing");
  assert.match(word.hint, /met, missed/);
  assert.ok(!JSON.stringify(word).includes("SECRET-WORD"));
  // an author of the whole report can add the text, and sees no words of it in a problem
  for (const named of [false, true]) {
    const request = { ...whole(), values: { customer, status: "SECRET-WORD" } };
    assert.match(errorsOf(request, named)[0]?.hint ?? "", /or add its text\.$/);
  }
});

/** The error of the check of `content` as the data of the report `report`, or of a whole request. */
async function dataError(content: string, set = {}, request: object = NAMED): Promise<DataError> {
  const data = [{ name: "sla", format: "csv", content, ...set }];
  const result = check({ ...request, data });
  assert.ok(result.valid, JSON.stringify(result));
  const failed: unknown = await checkRender(
    result.value,
    renderOptionsOf(settings, result.report),
  ).catch((error: unknown) => error);
  assert.ok(failed instanceof DataError, "the check passed");
  return failed;
}
const failure = async (content: string, report = NAMED.report) =>
  (await dataError(content, {}, { ...NAMED, report })).message;

test("a column the report needs is asked of the data, not of `types` the caller never sent", async () => {
  const missing = await dataError("service,secret\nWeb,1\n");
  assert.deepEqual([missing.path, missing.code], ["/data/0", "data-option"]);
  assert.match(missing.message, /lacks a column the report needs\. Column "uptime"/);
  assert.match(missing.hint ?? "", /^Give the data a column of that name/);
  const bare = await dataError("Web,1\n", { header: false });
  assert.equal(bare.path, "/data/0");
  assert.match(bare.message, /lacks a column the report needs\. Column "service"/);
  assert.match(bare.hint ?? "", /`header` false/);
  for (const { hint = "" } of [missing, bare]) assert.doesNotMatch(hint, /types/);
  // who sent the whole request finds the entry of `types`
  const types = monthly().data?.[0]?.types;
  const own = await dataError("service,secret\nWeb,1\n", { types }, whole());
  assert.equal(own.path, "/data/0/types/1");
  assert.match(own.hint ?? "", /`types`/);
});

test("no hint about the data tells a caller to change the description", async () => {
  for (const [content, code] of [
    ["service,uptime\nWeb,\n", "data-value-missing"],
    ["service,uptime\nWeb,high\n", "data-value"],
    ["service,uptime\n", "data-too-few-rows"],
  ] as const) {
    const error = await dataError(content);
    assert.equal(error.code, code);
    assert.ok(error.hint, code);
    assert.doesNotMatch(error.hint, /`types`|minRows|type/);
  }
});

test("the checks of the data hold and name the report's columns, never another one", async () => {
  assert.match(await failure("service,secret\nWeb,1\n"), /Column "uptime", data set "sla"\./);
  assert.match(await failure("service,uptime\nWeb,\n"), /Column "uptime", data set "sla"\./);
  assert.match(await failure("service,uptime\n"), /Data set "sla"\./);
  const twice = await failure("service,uptime,secret,secret\nWeb,1,2,3\n");
  assert.ok(!twice.includes("secret"), twice);
  // what the description holds that is no name: a field of it, a word, a title, a printed value
  for (const own of ["type", "met", "SLA report for {{customer}}", "Confidential"]) {
    const message = await failure(`service,uptime,${own},${own}\nWeb,1,2,3\n`, "pairs");
    assert.ok(!message.includes(own), message);
  }
  assert.ok(CSV.includes("uptime"));
});

test("the list shows what each report takes, as the page says", () => {
  const listed = listReports(reports);
  assert.deepEqual(
    listed.reports.map(({ name }) => name),
    ["monthly-sla", "pairs", "plain"],
  );
  assert.deepEqual({ reports: listed.reports.slice(0, 1) }, LIST);
  assert.deepEqual(listed.reports[2]?.data, []);
  assert.deepEqual(listReports(), { reports: [] });
});

test("oneOf holds only the words every block has that picks by the value", async () => {
  const description = monthly();
  const block = {
    type: "text",
    format: "markdown",
    content: { value: "status", texts: { missed: "Sorry.", late: "Late." } },
  };
  description.report.sections[0]?.blocks.push(block as never);
  const own = reportFolder({ "monthly.json": description });
  try {
    const loaded = await loadSettings([
      settingsFromObject({ reports: { dir: own.dir } }, "the test"),
    ]);
    assert.ok("settings" in loaded, JSON.stringify(loaded));
    const [report] = listReports(loaded.settings.reports.stored).reports;
    const late = validateRequest(
      { ...NAMED, report: "monthly", values: { customer: "A", status: "met" } },
      { reports: loaded.settings.reports.stored ?? {} },
    );
    assert.ok(!late.valid);
    assert.match(late.errors[0]?.hint ?? "", /written the same: missed\.$/);
    assert.deepEqual(
      report?.values.map(({ oneOf }) => oneOf),
      [undefined, ["missed"]],
    );
  } finally {
    own.remove();
  }
});
