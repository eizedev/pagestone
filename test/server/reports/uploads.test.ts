// Reports people upload over REST (docs/concepts/uploaded-reports.md): uploading one, printing it by
// its name, its versions, sharing it, and the trash. Who may do what: access.test.ts; what the server
// does beside its requests: watch.test.ts.
import assert from "node:assert/strict";
import { request, type ClientRequest } from "node:http";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { CSV, monthly, NAMED } from "../../engine/reports/own.ts";
import { waitFor } from "../../wait.ts";
import { lineOf } from "../helpers.ts";
import { said, titled, uploading } from "./own.ts";

const named = (report: string, more = {}) => ({ ...NAMED, report, ...more });

test("an uploaded report prints by its name, for its owner only, also after a restart", async (t) => {
  const server = await uploading(t);
  const answer = await server.as(
    "alice",
    "POST",
    "/v1/reports?name=sales/monthly",
    titled("First"),
  );
  assert.equal(answer.status, 201, await answer.clone().text());
  assert.equal(answer.headers.get("location"), "/v1/reports/sales/monthly");
  const { updatedAt, ...summary } = (await answer.json()) as Record<string, unknown>;
  assert.deepEqual(summary, { name: "sales/monthly", version: 1, shared: false });
  assert.ok(Math.abs(Date.parse(String(updatedAt)) - Date.now()) < 60_000);

  const print = await server.as("alice", "POST", "/v1/render", named("sales/monthly"));
  assert.equal(print.status, 200, await print.clone().text());
  assert.match(server.printed[0] ?? "", /First/);
  assert.equal((await lineOf(server, print)).report, "sales/monthly");
  assert.deepEqual(await said(server.as("bob", "POST", "/v1/render", named("sales/monthly"))), [
    422,
    "request-invalid",
  ]);
  const checked = server.as("alice", "POST", "/v1/validate", named("sales/monthly"));
  assert.equal((await said(checked))[0], 200);
  const job = await server.as("alice", "POST", "/v1/jobs", named("sales/monthly"));
  assert.equal(job.status, 202);

  const next = await server.again();
  const again = await next.as("alice", "POST", "/v1/render", named("sales/monthly"));
  assert.equal(again.status, 200, await again.clone().text());
  assert.match(next.printed[0] ?? "", /First/);
});

test("reading a report gives back the bytes somebody uploaded", async (t) => {
  const server = await uploading(t);
  const text = `${JSON.stringify(titled("Bytes"), null, 3)}\n\n`;
  assert.equal((await server.as("alice", "POST", "/v1/reports?name=a", text)).status, 201);
  const read = await server.as("alice", "GET", "/v1/reports/a");
  assert.equal(await read.text(), text);
  assert.equal(read.headers.get("report-version"), "1");
});

test("a new version prints, the old one stays and can be printed and taken over", async (t) => {
  const server = await uploading(t);
  const { as, printed } = server;
  await as("alice", "POST", "/v1/reports?name=a", titled("First"));
  const [status, second] = await said(as("alice", "PUT", "/v1/reports/a", titled("Second")));
  assert.equal(status, 200);
  assert.equal((second as { version: number }).version, 2);
  const print = async (more = {}) => {
    const answer = await as("alice", "POST", "/v1/render", named("a", more));
    assert.equal(answer.status, 200, await answer.clone().text());
    return /First|Second/.exec(printed.at(-1) ?? "")?.[0];
  };
  assert.equal(await print(), "Second");
  assert.equal(await print({ reportVersion: 1 }), "First");
  const old = await as("alice", "GET", "/v1/reports/a/versions/1");
  assert.deepEqual(await old.json(), titled("First"));
  const taken = await said(as("alice", "POST", "/v1/reports/a/versions/1/restore"));
  assert.equal((taken[1] as { version: number }).version, 3);
  assert.equal(await print(), "First");
  assert.equal(await print({ reportVersion: 3 }), "First");
  const [, list] = await said(as("alice", "GET", "/v1/reports/a/versions"));
  const { versions } = list as { versions: { version: number; restored?: number }[] };
  assert.deepEqual(
    versions.map(({ version, restored }) => [version, restored]),
    [
      [3, 1],
      [2, undefined],
      [1, undefined],
    ],
  );
});

test("a version the report does not have is an error at its place", async (t) => {
  const { as, folder } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=a", titled("First"));
  const errors = async (body: unknown) => {
    const answer = await as("alice", "POST", "/v1/render", body);
    assert.equal(answer.status, 422);
    const problem = (await answer.json()) as { errors: { path: string; code: string }[] };
    return problem.errors.map(({ path, code }) => [path, code]);
  };
  const unknown = [["/reportVersion", "report-version-unknown"]];
  assert.deepEqual(await errors(named("a", { reportVersion: 7 })), unknown);
  const { report, data } = { ...monthly(), data: NAMED.data };
  const whole = { schemaVersion: 1, report, data, reportVersion: 1 };
  assert.deepEqual(await errors(whole), unknown);
  const gone = [422, "report-version-unknown"];
  assert.deepEqual(await said(as("alice", "GET", "/v1/reports/a/versions/7")), gone);
  assert.deepEqual(await said(as("alice", "POST", "/v1/reports/a/versions/7/restore")), gone);
  // to who does not see the report, no version and no name is there
  const hidden = [404, "report-not-found"];
  assert.deepEqual(await said(as("bob", "GET", "/v1/reports/a/versions/7")), hidden);
  assert.ok(folder);
});

test("a change based on an older version changes nothing", async (t) => {
  const { as } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=a", titled("First"));
  const put = (title: string) => said(as("alice", "PUT", "/v1/reports/a?basedOn=1", titled(title)));
  // both at once: one of them was faster
  const statuses = (await Promise.all([put("Second"), put("Third")])).map(([status]) => status);
  assert.deepEqual(statuses.sort(), [200, 409]);
  assert.deepEqual(await put("Fourth"), [409, "report-changed"]);
  const read = await as("alice", "GET", "/v1/reports/a");
  assert.equal(read.headers.get("report-version"), "2");
});

test("the server keeps as many versions as the setting says", async (t) => {
  const { as } = await uploading(t, { PAGESTONE_REPORTS_KEEP_VERSIONS: "2" });
  await as("alice", "POST", "/v1/reports?name=a", titled("1"));
  await as("alice", "PUT", "/v1/reports/a", titled("2"));
  await as("alice", "PUT", "/v1/reports/a", titled("3"));
  assert.equal((await as("alice", "GET", "/v1/reports/a/versions/1")).status, 422);
  assert.equal((await as("alice", "GET", "/v1/reports/a/versions/2")).status, 200);
});

test("a deleted report no longer prints, comes back as it was, and goes for good", async (t) => {
  const { as } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=a&shared=true", titled("First"));
  assert.equal((await as("alice", "DELETE", "/v1/reports/a")).status, 204);
  assert.equal((await as("alice", "POST", "/v1/render", named("a"))).status, 422);
  assert.deepEqual(await said(as("alice", "GET", "/v1/reports/a")), [404, "report-not-found"]);
  const taken = await said(as("bob", "POST", "/v1/reports?name=a", titled("Mine")));
  assert.deepEqual(taken, [409, "report-name-taken"]);
  const [, trash] = await said(as("alice", "GET", "/v1/trash/reports"));
  const [entry] = (trash as { reports: Record<string, string>[] }).reports;
  assert.equal(entry?.name, "a");
  const days = (Date.parse(entry.removedAt ?? "") - Date.parse(entry.deletedAt ?? "")) / 86_400_000;
  assert.equal(days, 30);
  const back = await said(as("alice", "POST", "/v1/trash/reports/a/restore"));
  assert.deepEqual([back[0], (back[1] as { shared: boolean }).shared], [200, true]);
  assert.equal((await as("bob", "POST", "/v1/render", named("a"))).status, 200);
  await as("alice", "DELETE", "/v1/reports/a");
  assert.equal((await as("alice", "DELETE", "/v1/trash/reports/a")).status, 204);
  assert.equal((await as("bob", "POST", "/v1/reports?name=a", titled("Mine"))).status, 201);
});

test("its owner can read it there and keep it under another name", async (t) => {
  const { as } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=a/restore", titled("First"));
  await as("alice", "DELETE", "/v1/reports/a/restore");
  const read = await as("alice", "GET", "/v1/trash/reports/a/restore");
  assert.equal(read.status, 200);
  const copy = await as("alice", "POST", "/v1/reports?name=b", await read.text());
  assert.equal(copy.status, 201);
});

test("an invalid report is refused with its errors, and nothing is kept", async (t) => {
  const { as } = await uploading(t);
  const cases: [unknown, string][] = [
    [{ ...monthly(), values: { a: 1 } }, "/values"],
    [{ ...monthly(), template: "not-there" }, "/template"],
    [{ ...monthly(), template: { extends: "report" } }, "/template"],
  ];
  for (const [body, path] of cases) {
    const answer = await as("alice", "POST", "/v1/reports?name=a", body);
    assert.equal(answer.status, 422);
    const { errors } = (await answer.json()) as { errors: { path: string }[] };
    assert.ok(
      errors.some((error) => error.path === path),
      JSON.stringify(errors),
    );
  }
  // a template nobody offers comes with the other errors, not after them
  const both = await as("alice", "POST", "/v1/reports?name=a", {
    ...monthly(),
    template: "not-there",
    values: { a: 1 },
  });
  const { errors: all } = (await both.json()) as { errors: { path: string }[] };
  assert.deepEqual(all.map(({ path }) => path).sort(), ["/template", "/values"]);
  const noJson = await as("alice", "POST", "/v1/reports?name=a", "{ no json");
  assert.equal(noJson.status, 400);
  const problem = (await noJson.json()) as { code: string; detail: string };
  assert.equal(problem.code, "request-syntax");
  assert.match(problem.detail, /^The report is not JSON/);
  assert.deepEqual(await said(as("alice", "GET", "/v1/reports/a")), [404, "report-not-found"]);
});

test("names, sizes and types that cannot be are refused before anything is read", async (t) => {
  const { as, server } = await uploading(t);
  for (const name of ["", "a/versions", "../a", "A", "a//b", "a/b/c", "%00"]) {
    const answer = await said(as("alice", "POST", `/v1/reports?name=${name}`, monthly()));
    assert.deepEqual(answer, [422, "request-invalid"], name);
  }
  const query = await said(as("alice", "POST", "/v1/reports?name=a&shared=yes", monthly()));
  assert.deepEqual(query, [422, "request-invalid"]);
  assert.ok(server.url);
  const { data = [] } = monthly();
  const large = { ...monthly(), description: "x".repeat(17 * 1024 * 1024), data };
  assert.deepEqual(await said(as("alice", "POST", "/v1/reports?name=a", large)), [
    413,
    "request-too-large",
  ]);
  assert.ok(CSV);
});

/** The report with `columns` declared columns whose names have 400 characters each. */
const wide = (columns: number) => {
  const report = monthly();
  const types = Array.from({ length: columns }, (_, index) => ({
    column: `${String(index)}-${"c".repeat(400)}`,
    type: "text",
  }));
  return { ...report, data: report.data?.map((set) => ({ ...set, types })) };
};

test("a report that would fill the list is refused, and many large ones leave it whole", async (t) => {
  const { as } = await uploading(t);
  const answer = await as("alice", "POST", "/v1/reports?name=a", wide(190));
  assert.equal(answer.status, 422);
  const { errors } = (await answer.json()) as { errors: { code: string }[] };
  assert.ok(errors.some(({ code }) => code === "maxListed"));
  const count = 170;
  for (let index = 0; index < count; index += 1) {
    const path = `/v1/reports?name=r${String(index)}&shared=true`;
    assert.equal((await as("alice", "POST", path, wide(140))).status, 201);
  }
  const list = await (await as("bob", "GET", "/v1/reports")).text();
  assert.ok(list.length < 10 * 1024 * 1024, String(list.length));
  const { reports } = JSON.parse(list) as { reports: { data?: unknown }[] };
  assert.equal(reports.length, count, "every name is there");
  assert.ok(reports.some(({ data }) => data === undefined));
});

test("one caller's slow uploads leave room for others, and never stop making private", async (t) => {
  const server = await uploading(t);
  const { as } = server;
  await as("alice", "POST", "/v1/reports?name=mine&shared=true", titled("1"));
  await as("bob", "POST", "/v1/reports?name=ours&shared=true", titled("1"));
  const slow: ClientRequest[] = [];
  const sendSlowly = () => {
    const sent = request(new URL(`/v1/reports?name=s${String(slow.length)}`, server.server.url), {
      method: "POST",
      headers: { ...server.signedIn("bob"), "content-type": "application/json" },
    });
    sent.on("error", () => undefined);
    sent.write("{");
    slow.push(sent);
  };
  try {
    await waitFor("bob's uploads to fill his part", async () => {
      sendSlowly();
      // it has to come first, or it is the one refused
      await setTimeout(50);
      const [status] = await said(as("bob", "POST", "/v1/reports?name=ours", titled("1")));
      return status === 429;
    });
    assert.equal((await as("alice", "POST", "/v1/reports?name=b", titled("1"))).status, 201);
    assert.equal((await as("bob", "PATCH", "/v1/reports/ours", { shared: false })).status, 200);
  } finally {
    for (const each of slow) each.destroy();
  }
});

test("lists on their way are counted, so one caller fills neither memory nor every place", async (t) => {
  const server = await uploading(t);
  const { as } = server;
  // A list of about 8 MiB, where more uploaded reports make it no larger: the system's buffers between
  // server and caller take some MiB, and an answer that fits in them is no longer on its way.
  for (let index = 0; index < 140; index += 1) {
    const path = `/v1/reports?name=r${String(index)}&shared=true`;
    assert.equal((await as("alice", "POST", path, wide(140))).status, 201);
  }
  const unread: Response[] = [];
  const ask = async () => {
    const answer = await as("bob", "GET", "/v1/reports");
    // nobody reads a body of some MiB, so it stays on its way
    if (answer.status === 200) unread.push(answer);
    else await answer.text();
    return answer.status === 429;
  };
  try {
    await waitFor("bob's lists to fill his part", ask);
    assert.equal(unread.length, 4);
    const read = await as("alice", "GET", "/v1/reports/r1");
    assert.equal(read.status, 200);
    await read.text();
  } finally {
    for (const { body } of unread) await body?.cancel();
  }
  await waitFor("room again", async () => {
    const answer = await as("bob", "GET", "/v1/reports");
    await answer.text();
    return answer.status === 200;
  });
});
