// Behind a proxy that serves the server under a path (server.publicUrl with a path, #372): the
// answers that send a caller to another path of the server keep that path in front.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { after, before, test } from "node:test";
import { docsSite, started, type Started } from "./helpers.ts";
import { create, type Status } from "./jobs-helpers.ts";

let site: string;
let running: Started;
before(async () => {
  site = docsSite();
  running = await started(
    { PAGESTONE_SERVER_PUBLIC_URL: "http://127.0.0.1/pagestone/" },
    undefined,
    site,
  );
});
after(async () => {
  await running.server.close();
  rmSync(dirname(site), { recursive: true, force: true });
});

/** The Location of the answer to a GET of `path`, without following it. */
const locationOf = async (path: string, headers: Record<string, string> = {}) =>
  (await fetch(new URL(path, running.server.url), { headers, redirect: "manual" })).headers.get(
    "location",
  );

test("a new job's Location", async () => {
  const answer = await create(running);
  const { id } = (await answer.json()) as Status;
  assert.equal(answer.headers.get("location"), `/pagestone/v1/jobs/${id}`);
});

test("a browser's visit of the MCP endpoint", async () => {
  assert.equal(await locationOf("/mcp", { accept: "text/html" }), "/pagestone/");
});

test("the docs' redirects to a path with a slash", async () => {
  assert.equal(await locationOf("/docs"), "/pagestone/docs/");
  assert.equal(await locationOf("/docs/reference/rest-api"), "/pagestone/docs/reference/rest-api/");
});
