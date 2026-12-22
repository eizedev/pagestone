// The contract: every answer of the server, for every route and every problem a caller can meet, is
// one the OpenAPI document lists for its route, with the media type and the body it describes.
// A route or a status the document leaves out fails here, and so does a field of a problem that
// its schema does not name. A path the document does not list answers 404, which no path can list.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { JobTimeoutError, newToken, PdfEngineError, tokenHash } from "../../src/engine/index.ts";
import {
  docsSite,
  FAKE_PDF,
  fakeEngine,
  freePort,
  invoice,
  postJson,
  started,
  type Started,
} from "./helpers.ts";
import { startServer } from "../../src/server/index.ts";
import { waitFor } from "../wait.ts";
import { conformsTo, type Document } from "./contract-helpers.ts";

let running: Started;
let document: Document;
let site: string;

before(async () => {
  site = docsSite();
  running = await started({ PAGESTONE_LIMITS_REQUEST_BYTES: "100000" }, undefined, site);
  document = (await (
    await fetch(new URL("/v1/openapi.json", running.server.url))
  ).json()) as Document;
});
after(async () => {
  await running.server.close();
  rmSync(dirname(site), { recursive: true, force: true });
});

/** Checks `response` of `method` on `path` against the served document, or the one `within`. */
const conforms = (method: string, path: string, response: Response, within = document) =>
  conformsTo(within, method, path, response);

/** The status route of a new job, once it has finished. */
async function finishedJob(): Promise<URL> {
  const answer = await postJson(running.server, "/v1/jobs", invoice());
  const url = new URL(answer.headers.get("location") ?? "", running.server.url);
  return waitFor("the job finished", async () => {
    const { state } = (await (await fetch(url)).json()) as { state: string };
    return state !== "queued" && state !== "running" && url;
  });
}

/** Each answer a caller can get, as the request that gets it. */
const CASES: Record<string, () => Promise<[string, string, Response]>> = {
  "a PDF": async () => [
    "post",
    "/v1/render",
    await postJson(running.server, "/v1/render", invoice()),
  ],
  "a valid request": async () => [
    "post",
    "/v1/validate",
    await postJson(running.server, "/v1/validate", invoice()),
  ],
  "a body that is not JSON": async () => [
    "post",
    "/v1/render",
    await postJson(running.server, "/v1/render", "{"),
  ],
  "an invalid request": async () => [
    "post",
    "/v1/validate",
    await postJson(running.server, "/v1/validate", {}),
  ],
  "a body over the limit": async () => [
    "post",
    "/v1/validate",
    await postJson(running.server, "/v1/validate", "x".repeat(100_001)),
  ],
  "a body of another type": async () => [
    "post",
    "/v1/render",
    await fetch(new URL("/v1/render", running.server.url), { method: "POST", body: "x" }),
  ],
  "a wrong method": async () => [
    "post",
    "/v1/render",
    await fetch(new URL("/v1/render", running.server.url)),
  ],
  "a render the input cannot finish": async () => {
    running.engine.print = () => Promise.reject(new JobTimeoutError("print", 1));
    return ["post", "/v1/render", await postJson(running.server, "/v1/render", invoice())];
  },
  "a failed engine": async () => {
    running.engine.print = () => Promise.reject(new PdfEngineError("print-crash", "Crashed."));
    return ["post", "/v1/render", await postJson(running.server, "/v1/render", invoice())];
  },
  "an internal error": async () => {
    running.engine.print = () => Promise.reject(new Error("unplanned"));
    return ["post", "/v1/render", await postJson(running.server, "/v1/render", invoice())];
  },
  "a job created": async () => [
    "post",
    "/v1/jobs",
    await postJson(running.server, "/v1/jobs", invoice()),
  ],
  "a job's status": async () => ["get", "/v1/jobs/{id}", await fetch(await finishedJob())],
  "a job's PDF": async () => [
    "get",
    "/v1/jobs/{id}/result",
    await fetch(new URL(`${(await finishedJob()).pathname}/result`, running.server.url)),
  ],
  "a job without a PDF": async () => {
    running.engine.print = () => Promise.reject(new PdfEngineError("print-crash", "Crashed."));
    const url = await finishedJob();
    return ["get", "/v1/jobs/{id}/result", await fetch(new URL(`${url.pathname}/result`, url))];
  },
  "a failed job's status": async () => {
    running.engine.print = () => Promise.reject(new PdfEngineError("print-crash", "Crashed."));
    return ["get", "/v1/jobs/{id}", await fetch(await finishedJob())];
  },
  "a job removed": async () => [
    "delete",
    "/v1/jobs/{id}",
    await fetch(await finishedJob(), { method: "DELETE" }),
  ],
  "a job that does not exist": async () => [
    "get",
    "/v1/jobs/{id}",
    await fetch(new URL("/v1/jobs/AAAAAAAAAAAAAAAAAAAAAA", running.server.url)),
  ],
  "the document": async () => [
    "get",
    "/v1/openapi.json",
    await fetch(new URL("/v1/openapi.json", running.server.url)),
  ],
  "a token in the address": async () => [
    "get",
    "/healthz",
    await fetch(new URL("/healthz?access_token=x", running.server.url)),
  ],
  "the list of schemas": async () => [
    "get",
    "/v1/schemas/",
    await fetch(new URL("/v1/schemas/", running.server.url)),
  ],
  "a schema": async () => [
    "get",
    "/v1/schemas/{file}",
    await fetch(new URL("/v1/schemas/report-1.json", running.server.url)),
  ],
  "a schema the caller holds": async () => {
    const url = new URL("/v1/schemas/report-1.json", running.server.url);
    const etag = (await fetch(url)).headers.get("etag") ?? "";
    return ["get", "/v1/schemas/{file}", await fetch(url, { headers: { "if-none-match": etag } })];
  },
  "a schema that does not exist": async () => [
    "get",
    "/v1/schemas/{file}",
    await fetch(new URL("/v1/schemas/report-2.json", running.server.url)),
  ],
  "a page of the docs": async () => [
    "get",
    "/docs/{page}",
    await fetch(new URL("/docs/reference/rest-api/", running.server.url)),
  ],
  "a folder of the docs without its slash": async () => [
    "get",
    "/docs/{page}",
    await fetch(new URL("/docs/reference/rest-api", running.server.url), { redirect: "manual" }),
  ],
  "the docs without their slash": async () => [
    "get",
    "/docs",
    await fetch(new URL("/docs", running.server.url), { redirect: "manual" }),
  ],
  "a page the docs do not have": async () => [
    "get",
    "/docs/{page}",
    await fetch(new URL("/docs/nothing/", running.server.url)),
  ],
  "a printed example": async () => [
    "get",
    "/examples/{file}",
    await fetch(new URL("/examples/invoice.pdf", running.server.url)),
  ],
  "the request of an example": async () => [
    "get",
    "/examples/{file}",
    await fetch(new URL("/examples/invoice.json", running.server.url)),
  ],
  "an example there is not": async () => [
    "get",
    "/examples/{file}",
    await fetch(new URL("/examples/nothing.pdf", running.server.url)),
  ],
  "an example for a page of another site": async () => [
    "get",
    "/examples/{file}",
    await fetch(new URL("/examples/invoice.pdf", running.server.url), {
      headers: { "sec-fetch-site": "cross-site" },
    }),
  ],
  liveness: async () => ["get", "/healthz", await fetch(new URL("/healthz", running.server.url))],
  readiness: async () => ["get", "/readyz", await fetch(new URL("/readyz", running.server.url))],
};

for (const [name, run] of Object.entries(CASES)) {
  test(`answers ${name} as the OpenAPI document says`, async () => {
    running.engine.print = () => Promise.resolve(FAKE_PDF);
    const [method, path, response] = await run();
    await conforms(method, path, response);
  });
}

test("lists every status it answers with a problem as Problem Details", () => {
  for (const [path, operations] of Object.entries(document.paths)) {
    for (const [method, { responses }] of Object.entries(operations)) {
      for (const [status, answer] of Object.entries(responses)) {
        if (Number(status) < 400) continue;
        assert.ok(answer.content?.["application/problem+json"], `${method} ${path} ${status}`);
      }
    }
  }
});

test("declares X-Request-Id on every answer of the document", () => {
  for (const [path, operations] of Object.entries(document.paths)) {
    for (const [method, { responses }] of Object.entries(operations)) {
      for (const [status, answer] of Object.entries(responses)) {
        const header = answer.headers?.["X-Request-Id"];
        assert.equal(header?.required, true, `${method} ${path} ${status}`);
      }
    }
  }
});

test("answers a server that is not ready as the OpenAPI document says", async () => {
  const engine = fakeEngine();
  engine.start = () => new Promise(() => undefined);
  const server = await startServer({
    env: { PAGESTONE_SERVER_PORT: await freePort() },
    stderr: { write: () => true },
    engine,
  });
  assert.ok(typeof server !== "number");
  try {
    await conforms("get", "/readyz", await fetch(new URL("/readyz", server.url)));
  } finally {
    await server.close();
  }
});

test("answers 401 and 403 of a server with tokens as its OpenAPI document says", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-contract-"));
  t.after(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const config = join(folder, "config.json");
  const scopeless = newToken();
  const sha256 = tokenHash(scopeless).toString("base64url");
  writeFileSync(config, JSON.stringify({ auth: { tokens: [{ name: "a", sha256, scopes: [] }] } }));
  const signed = await started({ PAGESTONE_CONFIG: config });
  t.after(() => signed.server.close());
  const own = (await (
    await fetch(new URL("/v1/openapi.json", signed.server.url))
  ).json()) as Document;
  const render = (headers: Record<string, string>) =>
    fetch(new URL("/v1/render", signed.server.url), {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(invoice()),
    });
  await conforms("post", "/v1/render", await render({}), own);
  await conforms("post", "/v1/render", await render({ authorization: `Bearer ${scopeless}` }), own);
});
