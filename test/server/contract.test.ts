// The contract: every answer of the server, for every route and every problem a caller can meet, is
// one the OpenAPI document lists for its route, with the media type and the body it describes.
// A route or a status the document leaves out fails here, and so does a field of a problem that
// its schema does not name. A path the document does not list answers 404, which no path can list.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { Validator, type Schema } from "@cfworker/json-schema";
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
import { holdPrints } from "./jobs-helpers.ts";

type Operation = {
  responses: Record<string, { content?: Record<string, { schema?: Schema }> }>;
};
type Document = {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};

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

/** `schema` with its references into the components of `within` put in place, at any depth. */
function resolved(schema: Schema, within: Document = document): Schema {
  const ref = schema.$ref;
  if (typeof ref === "string" && ref.startsWith("#/components/schemas/")) {
    const found = within.components.schemas[ref.slice("#/components/schemas/".length)];
    assert.ok(found !== undefined, ref);
    return resolved(found, within);
  }
  const walk = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(walk)
      : typeof value === "object" && value !== null
        ? resolved(value, within)
        : value;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, walk(value)]));
}

/** Checks `response` of `method` on `path` against the document, or the one `within`. */
async function conforms(
  method: string,
  path: string,
  response: Response,
  within = document,
): Promise<void> {
  const operation = within.paths[path]?.[method];
  assert.ok(operation !== undefined, `${method} ${path} is not in the document`);
  const documented = operation.responses[String(response.status)];
  assert.ok(documented !== undefined, `${method} ${path} does not list ${String(response.status)}`);
  const type = response.headers.get("content-type")?.split(";")[0] ?? "";
  if (documented.content === undefined) {
    // an answer without a body, such as 204 or 304
    assert.equal(type, "", `${method} ${path} ${String(response.status)} sends a body`);
    assert.equal(await response.text(), "");
    return;
  }
  // a range such as */* stands for every type of the files of the docs
  const content = documented.content[type] ?? documented.content["*/*"];
  assert.ok(content !== undefined, `${method} ${path} ${String(response.status)} lists no ${type}`);
  if (type.endsWith("json") && content.schema !== undefined) {
    const body: unknown = await response.json();
    const result = new Validator(resolved(content.schema, within), "2020-12").validate(body);
    assert.ok(result.valid, `${method} ${path}: ${JSON.stringify(result.errors)}`);
    if (type === "application/problem+json") {
      assert.equal((body as { status: number }).status, response.status);
    }
  }
}

/** The status route of a new job, once it has finished. */
async function finishedJob(): Promise<URL> {
  const answer = await postJson(running.server, "/v1/jobs", invoice());
  const url = new URL(answer.headers.get("location") ?? "", running.server.url);
  for (let tries = 0; tries < 200; tries += 1) {
    const { state } = (await (await fetch(url)).json()) as { state: string };
    if (state !== "queued" && state !== "running") return url;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the job never finished");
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
    running.engine.print = () => Promise.reject(new PdfEngineError("crash", "Crashed."));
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
    running.engine.print = () => Promise.reject(new PdfEngineError("crash", "Crashed."));
    const url = await finishedJob();
    return ["get", "/v1/jobs/{id}/result", await fetch(new URL(`${url.pathname}/result`, url))];
  },
  "a failed job's status": async () => {
    running.engine.print = () => Promise.reject(new PdfEngineError("crash", "Crashed."));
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

test("answers a job past a limit and a job that runs as the OpenAPI document says", async () => {
  const busy = await started({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  // a print that waits until the stop cancels its job
  busy.engine.print = (_html, job) =>
    new Promise((_resolve, reject) => {
      job?.signal?.addEventListener("abort", () => {
        reject(job.signal?.reason as Error);
      });
    });
  try {
    const created = await postJson(busy.server, "/v1/jobs", invoice());
    const result = new URL(`${created.headers.get("location") ?? ""}/result`, busy.server.url);
    await conforms("get", "/v1/jobs/{id}/result", await fetch(result));
    await conforms("post", "/v1/jobs", await postJson(busy.server, "/v1/jobs", invoice()));
  } finally {
    await busy.server.close();
  }
});

test("answers a render the wait list has no room for as the OpenAPI document says", async () => {
  const busy = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(busy.engine);
  try {
    const first = postJson(busy.server, "/v1/render", invoice());
    await held.printing();
    await conforms("post", "/v1/render", await postJson(busy.server, "/v1/render", invoice()));
    held.finish();
    await conforms("post", "/v1/render", await first);
  } finally {
    await busy.server.close();
  }
});
