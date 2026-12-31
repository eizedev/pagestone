// How much of the reports a model gets over MCP (src/server/mcp/list.ts), and which tools a careful
// client asks its user about first.
import assert from "node:assert/strict";
import { cpSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { call } from "../../mcp/client.ts";
import { clientOf, titled, uploading } from "./own.ts";

test("a model finds what its list has no room for, and is asked before it shares", async (t) => {
  const server = await uploading(t);
  const client = await clientOf(server, "alice");
  for (const name of ["sales/a", "sales/b", "c"]) {
    await call(client, "create_report", { name, report: titled("1") });
  }
  const names = async (args: Record<string, unknown>) => {
    const { reports } = (await call(client, "list_reports", args)).data as {
      reports: { name: string; data?: unknown }[];
    };
    assert.ok(reports.every(({ data }) => data !== undefined));
    return reports.map(({ name }) => name);
  };
  assert.deepEqual(await names({}), ["c", "sales/a", "sales/b"]);
  assert.deepEqual(await names({ area: "sales" }), ["sales/a", "sales/b"]);
  assert.deepEqual(await names({ name: "sales/b" }), ["sales/b"]);
  assert.deepEqual(await names({ name: "nobody-has-it" }), []);
  const { tools } = await client.listTools();
  const asks = tools.filter(({ annotations }) => annotations?.destructiveHint);
  assert.deepEqual(
    asks.map(({ name }) => name).filter((name) => name.includes("report")),
    ["update_report", "share_report", "restore_report_version", "delete_report", "restore_report"],
  );
  const shared = { name: "d", report: titled("1"), shared: true };
  assert.equal(
    (await call(client, "create_report", shared)).isError,
    true,
    "only share_report shares",
  );
  assert.deepEqual(await names({ name: "d" }), []);
  await client.close();
});

test("a model gets no more of the list and of the trash than it can read", async (t) => {
  const server = await uploading(t);
  const { report, ...rest } = titled("1");
  const types = Array.from({ length: 190 }, (_, index) => ({
    column: `column ${String(index)} ${"x".repeat(60)}`,
    type: "text",
  }));
  const data = (rest.data ?? []).map((set) => ({
    ...set,
    types: [...(set.types ?? []), ...types],
  }));
  const names = Array.from({ length: 12 }, (_, index) => `r${String(index)}`);
  for (const name of names) {
    const kept = await server.as("alice", "POST", `/v1/reports?name=${name}`, {
      ...rest,
      report,
      data,
    });
    assert.equal(kept.status, 201, await kept.text());
  }
  const client = await clientOf(server, "alice");
  const sizeAndNote = async (tool: string) => {
    const { data: list } = await call(client, tool);
    return { size: JSON.stringify(list?.["reports"]).length, note: list?.["note"] };
  };
  const full = await server.as("alice", "GET", "/v1/reports");
  assert.ok((await full.text()).length > 100_000, "the list for a program has all of it");
  const list = await sizeAndNote("list_reports");
  assert.ok(list.size <= 48 * 1024 + 2);
  assert.match(String(list.note), /no room/);
  // one report in the trash, and its folder again under other names, each as long as it may be
  const longName = (index: number) => String(index).padEnd(64, "b");
  await server.as("alice", "POST", `/v1/reports?name=${longName(0)}`, titled("1"));
  await server.as("alice", "DELETE", `/v1/reports/${longName(0)}`);
  const folder = readdirSync(join(server.storage, "uploaded-reports")).find((name) =>
    name.includes(longName(0)),
  );
  assert.ok(folder);
  const copyOf = (index: number) => folder.replace(longName(0), longName(index));
  for (let index = 1; index < 400; index += 1) {
    const [from, to] = [folder, copyOf(index)].map((name) =>
      join(server.storage, "uploaded-reports", name),
    ) as [string, string];
    cpSync(from, to, { recursive: true });
  }
  const trash = await sizeAndNote("list_deleted_reports");
  assert.ok(trash.size > 40 * 1024 && trash.size <= 48 * 1024 + 2, String(trash.size));
  assert.match(String(trash.note), /left out/);
  await client.close();
});
