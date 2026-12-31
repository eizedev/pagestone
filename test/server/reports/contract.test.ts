// The contract of the routes of the uploaded reports: every answer is one the OpenAPI document of a
// server that takes uploads lists for its route (test/server/contract.test.ts does the others).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { conformsTo, type Document } from "../contract-helpers.ts";
import { monthly } from "../../engine/reports/own.ts";
import { titled, uploading, type Person } from "./own.ts";

/** A call, the route the document has it under, and the status it gets. */
type Case = [
  person: Person,
  method: string,
  path: string,
  route: string,
  status: number,
  body?: unknown,
];

const LIST = "/v1/reports";
const ONE = "/v1/reports/{name}";
const VERSIONS = `${ONE}/versions`;
const VERSION = `${VERSIONS}/{version}`;
const RESTORE = `${VERSION}/restore`;
const TRASH = "/v1/trash/reports";
const TRASHED = `${TRASH}/{name}`;

const CASES: readonly Case[] = [
  ["alice", "POST", "/v1/reports?name=a%2Fb", LIST, 201, titled("1")],
  ["ci", "POST", "/v1/reports?name=token", LIST, 201, titled("1")],
  ["dave", "POST", "/v1/reports?name=c", LIST, 403, titled("1")],
  ["bob", "POST", "/v1/reports?name=a/b", LIST, 409, titled("1")],
  ["bob", "POST", "/v1/reports", LIST, 422, titled("1")],
  ["bob", "POST", "/v1/reports?name=c", LIST, 415],
  ["bob", "POST", "/v1/reports?name=c", LIST, 413, { ...monthly(), a: "x".repeat(17 << 20) }],
  ["alice", "GET", "/v1/reports", LIST, 200],
  ["carol", "GET", "/v1/reports", LIST, 200],
  ["alice", "GET", "/v1/reports/a%2Fb", ONE, 200],
  ["bob", "GET", "/v1/reports/a/b", ONE, 404],
  ["alice", "PUT", "/v1/reports/a/b?basedOn=1", ONE, 200, titled("2")],
  ["alice", "PUT", "/v1/reports/a/b?basedOn=1", ONE, 409, titled("2")],
  ["alice", "PUT", "/v1/reports/a/b?basedOn=x", ONE, 422, titled("2")],
  ["bob", "PUT", "/v1/reports/sla", ONE, 403, titled("2")],
  ["bob", "GET", "/v1/reports/a/b/versions/1", VERSION, 404],
  ["alice", "PATCH", "/v1/reports/a/b", ONE, 200, { shared: true }],
  ["alice", "PATCH", "/v1/reports/a/b", ONE, 422, { shared: 1 }],
  ["alice", "PATCH", "/v1/reports/a/b", ONE, 422, { shared: true, a: "x".repeat(2000) }],
  ["alice", "GET", "/v1/reports/a/b/versions", VERSIONS, 200],
  ["alice", "GET", "/v1/reports/a/b/versions/1", VERSION, 200],
  ["alice", "GET", "/v1/reports/a/b/versions/9", VERSION, 422],
  ["alice", "POST", "/v1/reports/a/b/versions/1/restore", RESTORE, 200],
  ["bob", "POST", "/v1/reports/a/b/versions/1/restore", RESTORE, 403],
  ["alice", "DELETE", "/v1/reports/a/b/versions/1", VERSION, 405],
  ["alice", "DELETE", "/v1/reports/a/b", ONE, 204],
  ["alice", "GET", "/v1/trash/reports", TRASH, 200],
  ["carol", "GET", "/v1/trash/reports", TRASH, 200],
  ["alice", "GET", "/v1/trash/reports/a/b", TRASHED, 200],
  ["bob", "GET", "/v1/trash/reports/a/b", TRASHED, 404],
  ["alice", "POST", "/v1/trash/reports/a/b/restore", `${TRASHED}/restore`, 200],
  ["alice", "POST", "/v1/trash/reports/a/b/restore", `${TRASHED}/restore`, 404],
  ["alice", "DELETE", "/v1/reports/a/b", ONE, 204],
  ["alice", "DELETE", "/v1/trash/reports/a/b", TRASHED, 204],
];

test("every answer is one the document lists", async (t) => {
  const first = await uploading(t);
  writeFileSync(join(first.folder, "sla.json"), JSON.stringify(titled("Operator's")));
  const { as } = await first.again();
  const document = (await (await as("alice", "GET", "/v1/openapi.json")).json()) as Document;
  for (const [person, method, path, route, status, body] of CASES) {
    const answer = await as(person, method, path, body);
    assert.equal(answer.status, status, `${person} ${method} ${path}`);
    // a method the route does not take has no operation: that of its GET lists the 405
    const listed = status === 405 ? "get" : method.toLowerCase();
    await conformsTo(document, listed, route, answer);
  }
  const { security } = document.paths[ONE]?.delete as unknown as { security: unknown };
  assert.deepEqual(security, [{ bearer: ["reports:delete"] }, { bearer: ["reports:manage"] }]);
  const schema = await as("alice", "GET", "/v1/schemas/description-1.json");
  assert.equal(schema.status, 200);
});
