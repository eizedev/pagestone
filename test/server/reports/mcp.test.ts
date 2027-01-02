// The MCP tools for the reports people upload (docs/reference/mcp.md#uploaded-reports): who sees
// which tool, and that they follow the same rights as REST (access.test.ts).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { request, type ClientRequest } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { NAMED } from "../../engine/reports/own.ts";
import { call, ERAS, type Era } from "../../mcp/client.ts";
import { waitFor } from "../../wait.ts";
import { lineOf, linesOf } from "../helpers.ts";
import { clientOf, said, titled, uploading, type Person, type Uploading } from "./own.ts";

/** The tools for reports `person` sees, in the order of the list. */
async function toolsOf(server: Uploading, person: Person) {
  const client = await clientOf(server, person);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map(({ name }) => name).filter((name) => name.includes("report"));
}

const PRINT = ["validate_report", "render_report", "list_reports"];
const CHANGE = ["update_report", "share_report", "restore_report_version"];
const DELETE = ["delete_report", "list_deleted_reports", "restore_report"];

test("each caller sees the tools their token opens, and no others", async (t) => {
  const server = await uploading(t);
  const all = [...PRINT, "get_report", "create_report", ...CHANGE, ...DELETE];
  assert.deepEqual(await toolsOf(server, "alice"), all);
  assert.deepEqual(await toolsOf(server, "carol"), all);
  assert.deepEqual(await toolsOf(server, "dave"), [...PRINT, "get_report"]);
  const client = await clientOf(server, "dave");
  await assert.rejects(call(client, "delete_report", { name: "a" }), /delete_report/);
  await client.close();
});

test("without uploads, the tools and their descriptions are those of every server", async (t) => {
  const server = await uploading(t, { PAGESTONE_STORAGE_DIR: "" });
  assert.deepEqual(await toolsOf(server, "alice"), PRINT);
  const client = await clientOf(server, "alice");
  assert.doesNotMatch(client.getInstructions() ?? "", /upload/);
  const { tools } = await client.listTools();
  assert.doesNotMatch(JSON.stringify(tools), /upload/);
  await client.close();
});

for (const era of Object.keys(ERAS) as Era[]) {
  test(`a model uploads a report, prints it, changes it, and deletes it, ${era}`, async (t) => {
    const server = await uploading(t);
    const client = await clientOf(server, "alice", era);
    const ok = async (tool: string, args: Record<string, unknown>) => {
      const result = await call(client, tool, args);
      assert.equal(result.isError, false, result.text);
      return result.data ?? {};
    };
    const kept = await ok("create_report", { name: "a", report: titled("First") });
    assert.deepEqual([kept["version"], kept["shared"]], [1, false]);
    await ok("render_report", { request: { ...NAMED, report: "a" } });
    assert.match(server.printed.at(-1) ?? "", /First/);
    const read = await ok("get_report", { name: "a" });
    assert.deepEqual(read["report"], titled("First"));
    await ok("update_report", { name: "a", report: titled("Second"), basedOn: read["version"] });
    const late = await call(client, "update_report", {
      name: "a",
      report: titled("Third"),
      basedOn: 1,
    });
    assert.deepEqual([late.isError, late.data?.["code"]], [true, "report-changed"]);
    await ok("render_report", { request: { ...NAMED, report: "a", reportVersion: 1 } });
    assert.match(server.printed.at(-1) ?? "", /First/);
    await ok("restore_report_version", { name: "a", version: 1 });
    await ok("share_report", { name: "a", shared: true });
    await ok("delete_report", { name: "a" });
    const { reports } = (await ok("list_deleted_reports", {})) as { reports: { name: string }[] };
    assert.deepEqual(
      reports.map(({ name }) => name),
      ["a"],
    );
    assert.equal((await ok("restore_report", { name: "a" }))["shared"], true);
    await client.close();
  });
}

test("a private report answers every tool like a name nobody has", async (t) => {
  const server = await uploading(t, { PAGESTONE_REPORTS_OTHERS_MAY_CHANGE: "true" });
  await server.as("alice", "POST", "/v1/reports?name=secret", titled("HIDDEN-TITLE"));
  const client = await clientOf(server, "bob");
  const report = titled("Other");
  const calls: [string, Record<string, unknown>][] = [
    ["get_report", {}],
    ["update_report", { report, basedOn: 1 }],
    ["share_report", { shared: true }],
    ["restore_report_version", { version: 1 }],
    ["delete_report", {}],
    ["restore_report", {}],
  ];
  for (const [tool, args] of calls) {
    const [secret, free] = await Promise.all(
      ["secret", "nobody-has-it"].map((name) => call(client, tool, { ...args, name })),
    );
    assert.deepEqual(secret, free, tool);
    assert.equal(secret?.data?.["code"], "report-not-found", tool);
  }
  const print = (name: string) =>
    call(client, "render_report", { request: { ...NAMED, report: name } });
  assert.deepEqual(await print("secret"), await print("nobody-has-it"));
  assert.deepEqual((await call(client, "list_reports")).data, { reports: [] });
  await client.close();
  const manager = await clientOf(server, "carol");
  const list = await call(manager, "list_reports");
  assert.deepEqual(list.data, { reports: [], private: [{ name: "secret", owner: "alice" }] });
  assert.equal((await call(manager, "get_report", { name: "secret" })).isError, true);
  await manager.close();
});

test("the log line of a call names the tool and the report, once it succeeded", async (t) => {
  const server = await uploading(t);
  const client = await clientOf(server, "alice");
  await call(client, "create_report", { name: "a", report: titled("1") });
  await call(client, "get_report", { name: "guessed" });
  await client.close();
  await lineOf(server, await server.as("alice", "GET", "/v1/reports"));
  const lines = linesOf(server).filter(({ tool }) => tool !== undefined);
  assert.deepEqual(
    lines.map(({ tool, report, code }) => [tool, report, code]),
    [
      ["create_report", "a", undefined],
      ["get_report", undefined, "report-not-found"],
    ],
  );
});

test("a token that may only upload reaches the endpoint, for its own tools", async (t) => {
  const server = await uploading(t);
  const client = await clientOf(server, "nora");
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    "create_report",
    "get_schema",
    "list_templates",
  ]);
  const kept = await call(client, "create_report", { name: "a", report: titled("1") });
  assert.equal(kept.isError, false, kept.text);
  await client.close();
  assert.deepEqual(await said(server.as("nora", "GET", "/v1/reports/a")), [
    403,
    "insufficient-scope",
  ]);
});

test("no tool removes a report for good, not even one nobody can read", async (t) => {
  const server = await uploading(t);
  await server.as("alice", "POST", "/v1/reports?name=a", titled("First"));
  writeFileSync(join(server.storage, "uploaded-reports", "r~a~", "000001.json"), "{");
  const manager = await clientOf(server, "carol");
  assert.equal((await call(manager, "delete_report", { name: "a" })).isError, true);
  await manager.close();
  assert.equal((await server.as("carol", "DELETE", "/v1/reports/a")).status, 204);
  assert.equal((await server.as("alice", "POST", "/v1/reports?name=a", titled("1"))).status, 201);
});

test("a request holds one message: an array of calls is refused, and none of them runs", async (t) => {
  const server = await uploading(t);
  for (const name of ["a", "b"])
    await server.as("alice", "POST", `/v1/reports?name=${name}`, titled("1"));
  const remove = (name: string) => ({
    jsonrpc: "2.0",
    id: name,
    method: "tools/call",
    params: { name: "delete_report", arguments: { name } },
  });
  for (const body of [[remove("a"), remove("b")], [remove("a")], []]) {
    const answer = await fetch(new URL("/mcp", server.server.url), {
      method: "POST",
      headers: {
        ...server.signedIn("alice"),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
    });
    assert.equal(answer.status, 400);
    const { id, error } = (await answer.json()) as {
      id: unknown;
      error: { code: number; message: string };
    };
    assert.deepEqual([id, error.code], [null, -32600]);
    assert.match(error.message, /one JSON-RPC message/);
  }
  assert.equal((await server.as("alice", "GET", "/v1/reports/a")).status, 200);
});

test("the places for files and lists count over REST and MCP together", async (t) => {
  const server = await uploading(t);
  const description = titled("Large");
  const block = { type: "text", format: "markdown", content: "word ".repeat(18_000) };
  const { report } = description;
  // more than the buffers of a connection take, or an answer nobody reads would be sent all the same
  const large = {
    ...description,
    report: { ...report, sections: [{ blocks: Array.from({ length: 150 }, () => block) }] },
  };
  const kept = await server.as("alice", "POST", "/v1/reports?name=large&shared=true", large);
  assert.equal(kept.status, 201, await kept.text());
  // nobody reads these, so they stay on their way
  const unread = await Promise.all(
    Array.from({ length: 4 }, () => server.as("bob", "GET", "/v1/reports/large")),
  );
  const [bob, alice] = await Promise.all([clientOf(server, "bob"), clientOf(server, "alice")]);
  try {
    for (const [tool, args] of [
      ["get_report", { name: "large" }],
      ["list_reports", {}],
      ["list_deleted_reports", {}],
      ["restore_report_version", { name: "large", version: 1 }],
    ] as const) {
      const refused = await call(bob, tool, args);
      assert.equal(refused.data?.["code"], "server-busy", tool);
    }
    assert.equal((await call(alice, "list_reports")).isError, false);
  } finally {
    for (const { body } of unread) await body?.cancel();
    await Promise.all([bob.close(), alice.close()]);
  }
});

test("one caller's uploads over REST and MCP share their half of the places", async (t) => {
  const server = await uploading(t);
  const [bob, alice] = await Promise.all([clientOf(server, "bob"), clientOf(server, "alice")]);
  const slow: ClientRequest[] = [];
  let count = 0;
  const own = { name: "own", report: titled("1") };
  await call(bob, "create_report", own);
  const upload = (client: typeof bob) =>
    call(client, "create_report", { name: `n${String((count += 1))}`, report: titled("1") });
  try {
    await waitFor("bob's uploads to fill his part", async () => {
      const sent = request(new URL(`/v1/reports?name=s${String(slow.length)}`, server.server.url), {
        method: "POST",
        headers: { ...server.signedIn("bob"), "content-type": "application/json" },
      });
      sent.on("error", () => undefined);
      sent.write("{");
      slow.push(sent);
      await setTimeout(50);
      return (await upload(bob)).data?.["code"] === "server-busy";
    });
    const update = await call(bob, "update_report", { ...own, basedOn: 1 });
    assert.equal(update.data?.["code"], "server-busy");
    assert.equal((await upload(alice)).isError, false);
  } finally {
    for (const each of slow) each.destroy();
    await Promise.all([bob.close(), alice.close()]);
  }
});
