// Who may do what with an uploaded report (docs/concepts/uploaded-reports.md#who-may-do-what), over
// REST: a report a caller does not see answers like a name nobody has, wherever it is asked for.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { NAMED } from "../../engine/reports/own.ts";
import { call, httpClient } from "../../mcp/client.ts";
import { linesOf } from "../helpers.ts";
import { said, titled, uploading, type Person, type Uploading } from "./own.ts";

const named = (report: string) => ({ ...NAMED, report });

/** Every call on a report, each with what it sends. */
const CALLS: [method: string, path: string, body?: unknown][] = [
  ["GET", ""],
  ["GET", "/versions"],
  ["GET", "/versions/1"],
  ["PUT", "", titled("Other")],
  ["PATCH", "", { shared: true }],
  ["POST", "/versions/1/restore"],
  ["DELETE", ""],
];

const NOT_FOUND = [404, "report-not-found"];

test("a private report answers like a name nobody has, on every call", async (t) => {
  const { as } = await uploading(t, { PAGESTONE_REPORTS_OTHERS_MAY_CHANGE: "true" });
  await as("alice", "POST", "/v1/reports?name=secret", titled("First"));
  /** The whole answer but its id, so that nothing in it tells the two apart. */
  const whole = async (person: Person, name: string, [method, path, body]: (typeof CALLS)[0]) => {
    const answer = await as(person, method, `/v1/reports/${name}${path}`, body);
    const { requestId, ...problem } = (await answer.json()) as Record<string, unknown>;
    assert.ok(requestId);
    return [answer.status, problem];
  };
  for (const call of CALLS) {
    for (const person of ["bob", "ci"] as const) {
      const answer = await whole(person, "secret", call);
      assert.deepEqual(answer, await whole(person, "nobody-has-it", call), call.join(" "));
      assert.equal(answer[0], 404);
    }
  }
  const prints = await Promise.all(
    ["secret", "nobody-has-it"].map(async (name) => {
      const answer = await as("bob", "POST", "/v1/render", named(name));
      const { requestId, ...problem } = (await answer.json()) as Record<string, unknown>;
      assert.ok(requestId);
      return problem;
    }),
  );
  assert.deepEqual(prints[0], prints[1]);
  assert.deepEqual(await said(as("bob", "GET", "/v1/reports")), [200, { reports: [] }]);
  assert.deepEqual(await said(as("bob", "GET", "/v1/trash/reports/secret")), NOT_FOUND);
});

/** What each caller gets on every call to a report alice made, in the order of CALLS. */
async function table(server: Uploading, person: Person, shared: boolean) {
  const answers: unknown[] = [];
  for (const [index, [method, path, body]] of CALLS.entries()) {
    const name = `r${String(index)}-${person}-${String(shared)}`;
    const query = `name=${name}&shared=${String(shared)}`;
    assert.equal(
      (await server.as("alice", "POST", `/v1/reports?${query}`, titled("1"))).status,
      201,
    );
    const [status, answer] = await said(
      server.as(person, method, `/v1/reports/${name}${path}`, body),
    );
    answers.push(status < 300 ? status : answer);
  }
  return answers;
}

suite("who may do what", () => {
  const MISSING = "report-not-found";
  const NOT_YOURS = "report-not-yours";
  const NO_SCOPE = "insufficient-scope";
  const ALL = [200, 200, 200, 200, 200, 200, 204];

  test("with a report somebody else shared", async (t) => {
    const server = await uploading(t);
    const others = [200, 200, 200, NOT_YOURS, NOT_YOURS, NOT_YOURS, NOT_YOURS];
    assert.deepEqual(await table(server, "bob", true), others);
    assert.deepEqual(await table(server, "carol", true), ALL);
    const reader = [200, 200, 200, NO_SCOPE, NO_SCOPE, NO_SCOPE, NO_SCOPE];
    assert.deepEqual(await table(server, "dave", true), reader);
  });

  test("with a report of one's own", async (t) => {
    const server = await uploading(t);
    assert.deepEqual(await table(server, "alice", false), ALL);
  });

  test("with a private report of another: who manages reports may only delete it", async (t) => {
    const server = await uploading(t);
    const manager = [MISSING, MISSING, MISSING, MISSING, MISSING, MISSING, 204];
    assert.deepEqual(await table(server, "carol", false), manager);
  });

  test("where others may change what is shared", async (t) => {
    const server = await uploading(t, { PAGESTONE_REPORTS_OTHERS_MAY_CHANGE: "true" });
    const others = [200, 200, 200, 200, NOT_YOURS, 200, NOT_YOURS];
    assert.deepEqual(await table(server, "bob", true), others);
  });
});

test("who manages reports sees the name and owner of a private one, nothing else", async (t) => {
  const server = await uploading(t);
  const { as } = server;
  await as("alice", "POST", "/v1/reports?name=secret", titled("HIDDEN-TITLE"));
  const [, list] = await said(as("carol", "GET", "/v1/reports"));
  assert.deepEqual(list, { reports: [], private: [{ name: "secret", owner: "alice" }] });
  assert.equal((await as("carol", "POST", "/v1/render", named("secret"))).status, 422);
  await as("carol", "DELETE", "/v1/reports/secret");
  const [, trash] = await said(as("carol", "GET", "/v1/trash/reports"));
  assert.deepEqual(trash, { reports: [{ name: "secret", owner: "alice", mine: false }] });
  assert.deepEqual(await said(as("carol", "GET", "/v1/trash/reports/secret")), NOT_FOUND);
  assert.equal((await as("carol", "POST", "/v1/trash/reports/secret/restore")).status, 200);
  assert.equal((await as("alice", "POST", "/v1/render", named("secret"))).status, 200);
});

test("the log names neither a title nor a name a caller only guessed", async (t) => {
  const server = await uploading(t);
  const { as } = server;
  await as("alice", "POST", "/v1/reports?name=secret", titled("HIDDEN-TITLE"));
  await as("bob", "GET", "/v1/reports/secret");
  await as("bob", "GET", "/v1/reports/guessed-name");
  await as("bob", "POST", "/v1/render", named("secret"));
  await server.server.close();
  assert.doesNotMatch(server.stderr, /HIDDEN-TITLE|guessed-name/);
  const lines = linesOf(server).filter(({ report }) => report === "secret");
  assert.deepEqual(
    lines.map(({ status }) => status),
    [201],
  );
});

test("the list shows each caller their own and what is shared", async (t) => {
  const { as, folder } = await uploading(t);
  assert.ok(folder);
  await as("alice", "POST", "/v1/reports?name=sales/mine", titled("1"));
  await as("alice", "POST", "/v1/reports?name=sales/ours&shared=true", titled("1"));
  await as("bob", "POST", "/v1/reports?name=other", titled("1"));
  const names = async (person: Person, query = "") => {
    const [, list] = await said(as(person, "GET", `/v1/reports${query}`));
    const { reports } = list as { reports: { name: string; mine: boolean; owner?: string }[] };
    return reports.map(({ name, mine, owner }) => (owner ? [name, mine, owner] : [name, mine]));
  };
  const ours = ["sales/ours", false];
  assert.deepEqual(await names("alice"), [
    ["sales/mine", true],
    ["sales/ours", true],
  ]);
  assert.deepEqual(await names("bob"), [["other", true], ours]);
  assert.deepEqual(await names("bob", "?area=sales"), [ours]);
  assert.deepEqual(await names("dave"), [ours]);
  assert.deepEqual(await names("carol"), [["sales/ours", false, "alice"]]);
});

test("a private report of a static token warns that whoever has the token sees it", async (t) => {
  const { as } = await uploading(t);
  const upload = async (person: Person, query: string) => {
    const [, body] = await said(as(person, "POST", `/v1/reports?${query}`, titled("1")));
    return (body as { warnings?: { code: string }[] }).warnings?.map(({ code }) => code);
  };
  assert.deepEqual(await upload("ci", "name=a"), ["report-visible-to-token"]);
  assert.equal(await upload("ci", "name=b&shared=true"), undefined);
  assert.equal(await upload("alice", "name=c"), undefined);
});

suite("a name the operator's folder has too", () => {
  const withFolder = async (t: Parameters<typeof uploading>[0]) => {
    const server = await uploading(t);
    writeFileSync(join(server.folder, "sla.json"), JSON.stringify(titled("Operator's")));
    return server.again();
  };

  test("cannot be uploaded, changed or deleted, and prints for everyone", async (t) => {
    const { as } = await withFolder(t);
    const upload = as("alice", "POST", "/v1/reports?name=sla", titled("Mine"));
    assert.deepEqual(await said(upload), [409, "report-name-taken"]);
    for (const [method, path, body] of CALLS) {
      const answer = await said(as("carol", method, `/v1/reports/sla${path}`, body));
      assert.deepEqual(answer, [403, "report-not-yours"], `${method} ${path}`);
    }
    assert.equal((await as("bob", "POST", "/v1/render", named("sla"))).status, 200);
  });

  test("that came later leaves the uploaded report to who sees it", async (t) => {
    const first = await uploading(t);
    await first.as("alice", "POST", "/v1/reports?name=sla", titled("Mine"));
    writeFileSync(join(first.folder, "sla.json"), JSON.stringify(titled("Theirs")));
    const { as, printed } = await first.again();
    await as("alice", "POST", "/v1/render", named("sla"));
    await as("bob", "POST", "/v1/render", named("sla"));
    assert.match(printed[0] ?? "", /Mine/);
    assert.match(printed[1] ?? "", /Theirs/);
    const share = as("alice", "PATCH", "/v1/reports/sla", { shared: true });
    assert.deepEqual(await said(share), [409, "report-name-taken"]);
    // from the trash, only who can read the file there is told to
    await as("alice", "DELETE", "/v1/reports/sla");
    const hint = async (person: Person) => {
      const back = await as(person, "POST", "/v1/trash/reports/sla/restore");
      assert.equal(back.status, 409);
      return ((await back.json()) as { hint: string }).hint;
    };
    assert.match(await hint("alice"), /^Read its file/);
    assert.match(await hint("carol"), /^With the scope render, its owner can read its file/);
  });
});

test("who only uses another's shared report never learns who uploaded it", async (t) => {
  const server = await uploading(t);
  const { as } = server;
  await as("alice", "POST", "/v1/reports?name=ours&shared=true", titled("Shared"));
  await as("alice", "PUT", "/v1/reports/ours?basedOn=1", titled("Shared"));
  const [, list] = await said(as("bob", "GET", "/v1/reports"));
  const [entry] = (list as { reports: Record<string, unknown>[] }).reports;
  assert.deepEqual(
    ["version", "shared", "mine", "owner"].map((field) => entry?.[field]),
    [2, true, false, undefined],
  );
  const asked: [string, string, unknown?][] = [
    ["GET", "/v1/reports"],
    ["GET", "/v1/reports/ours"],
    ["GET", "/v1/reports/ours/versions"],
    ["GET", "/v1/reports/ours/versions/1"],
    ["GET", "/v1/trash/reports"],
    ["POST", "/v1/reports?name=ours", titled("Mine")],
    ["PUT", "/v1/reports/ours?basedOn=2", titled("Mine")],
    ["PATCH", "/v1/reports/ours", { shared: false }],
    ["POST", "/v1/reports/ours/versions/1/restore"],
    ["DELETE", "/v1/reports/ours"],
    ["POST", "/v1/render", { ...named("ours"), reportVersion: 9 }],
  ];
  for (const [method, path, body] of asked) {
    const answer = await as("bob", method, path, body);
    const headers = JSON.stringify([...answer.headers]);
    assert.doesNotMatch(headers + (await answer.text()), /alice/, `${method} ${path}`);
  }
  const client = await httpClient(
    new URL("/mcp", server.server.url),
    "modern",
    server.signedIn("bob"),
  );
  const tools: [string, Record<string, unknown>][] = [
    ["list_reports", {}],
    ["get_report", { name: "ours" }],
    ["get_report", { name: "ours", version: 1 }],
    ["create_report", { name: "ours", report: titled("Mine") }],
    ["update_report", { name: "ours", report: titled("Mine"), basedOn: 2 }],
    ["share_report", { name: "ours", shared: false }],
    ["restore_report_version", { name: "ours", version: 1 }],
    ["delete_report", { name: "ours" }],
    ["list_deleted_reports", {}],
  ];
  for (const [tool, args] of tools) {
    assert.doesNotMatch(JSON.stringify(await call(client, tool, args)), /alice/, tool);
  }
  await client.close();
});

test("sharing shows no version from before", async (t) => {
  const { as } = await uploading(t, { PAGESTONE_REPORTS_OTHERS_MAY_CHANGE: "true" });
  await as("alice", "POST", "/v1/reports?name=a", titled("SECRET-FIRST"));
  await as("alice", "PUT", "/v1/reports/a", titled("Second"));
  await as("alice", "PATCH", "/v1/reports/a", { shared: true });
  await as("alice", "PUT", "/v1/reports/a", titled("Third"));
  const versionsOf = async (person: Person) => {
    const [, list] = await said(as(person, "GET", "/v1/reports/a/versions"));
    return (list as { versions: { version: number }[] }).versions.map(({ version }) => version);
  };
  assert.deepEqual(await versionsOf("alice"), [3, 2, 1]);
  for (const person of ["bob", "carol"] as const) {
    assert.deepEqual(await versionsOf(person), [3, 2]);
    const first = await said(as(person, "GET", "/v1/reports/a/versions/1"));
    assert.deepEqual(first, await said(as(person, "GET", "/v1/reports/a/versions/9")));
    const back = await said(as(person, "POST", "/v1/reports/a/versions/1/restore"));
    assert.deepEqual(back, first);
    const print = await as(person, "POST", "/v1/render", { ...named("a"), reportVersion: 1 });
    assert.match(await print.text(), /report-version-unknown/);
  }
});

test("who may only upload can share with the upload, and change nothing afterwards", async (t) => {
  const { as } = await uploading(t);
  const upload = await as("nora", "POST", "/v1/reports?name=a&shared=true", titled("1"));
  assert.equal(upload.status, 201);
  assert.equal((await as("dave", "POST", "/v1/render", named("a"))).status, 200);
  for (const shared of [true, false]) {
    const later = await said(as("nora", "PATCH", "/v1/reports/a", { shared }));
    assert.deepEqual(later, [403, "insufficient-scope"]);
  }
  const change = await said(as("nora", "PUT", "/v1/reports/a", titled("2")));
  assert.deepEqual(change, [403, "insufficient-scope"]);
  const again = await said(as("nora", "POST", "/v1/reports?name=a&shared=true", titled("2")));
  assert.deepEqual(again, [409, "report-name-taken"]);
});

test("who brings back another's private report learns nothing of it but the name", async (t) => {
  const { as } = await uploading(t);
  await as("alice", "POST", "/v1/reports?name=secret", titled("1"));
  await as("alice", "DELETE", "/v1/reports/secret");
  const back = await said(as("carol", "POST", "/v1/trash/reports/secret/restore"));
  assert.deepEqual(back, [200, { name: "secret" }]);
});
