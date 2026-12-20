// The REST server as a caller meets it: its routes, the status and code of each problem, and how it
// starts and refuses to. The print engine is a fake (helpers.ts); render.test.ts prints for real.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { PdfEngineError } from "../../src/engine/index.ts";
import { isLoopback } from "../../src/server/open.ts";
import { startServer } from "../../src/server/start.ts";
import {
  FAKE_PDF,
  fakeEngine,
  freePort,
  invoice,
  linesOf,
  postJson,
  problemOf,
  readExample,
  started,
  type Started,
  waiting,
} from "./helpers.ts";
import { waitFor } from "../wait.ts";

suite("the routes", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("renders a request to the PDF", async () => {
    const response = await postJson(running.server, "/v1/render", readExample("invoice.json"));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), FAKE_PDF);
  });

  test("validates a request without rendering it", async () => {
    let printed = 0;
    running.engine.print = () => {
      printed += 1;
      return Promise.resolve(FAKE_PDF);
    };
    const response = await postJson(running.server, "/v1/validate", invoice());
    assert.deepEqual([response.status, await response.json()], [200, { valid: true }]);
    assert.equal(printed, 0);
  });

  test("answers whether it lives and whether it is ready", async () => {
    for (const [path, status] of [
      ["/healthz", "ok"],
      ["/readyz", "ready"],
    ] as const) {
      const response = await fetch(new URL(path, running.server.url));
      assert.deepEqual([response.status, await response.json()], [200, { status }]);
    }
  });

  test("serves its OpenAPI document under the operator's name", async () => {
    const response = await fetch(new URL("/v1/openapi.json", running.server.url));
    const document = (await response.json()) as { info: { title: string } };
    assert.equal(document.info.title, "Pagestone");
  });

  test("answers a path it does not know with 404, a wrong method with 405 and Allow", async () => {
    const unknown = await fetch(new URL("/v1/nothing", running.server.url));
    assert.equal(unknown.status, 404);
    assert.equal(unknown.headers.get("content-type"), "application/problem+json; charset=utf-8");
    const wrong = await fetch(new URL("/v1/render", running.server.url));
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get("allow"), "POST");
    assert.equal(((await wrong.json()) as { code: string }).code, "method-not-allowed");
  });
});

suite("the problems of a render", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("a failure of the print engine is 503 with its code", async () => {
    running.engine.print = () =>
      Promise.reject(new PdfEngineError("print-crash", "The browser crashed."));
    const response = await postJson(running.server, "/v1/render", invoice());
    assert.deepEqual(await problemOf(response), [503, "print-crash"]);
  });

  test("an error nobody planned for is internal, 500, and tells nothing of it", async () => {
    const secret = "Rows of Globex Logistics plc at /srv/data";
    running.engine.print = () => Promise.reject(new TypeError(secret));
    const response = await postJson(running.server, "/v1/render", invoice());
    const text = await response.clone().text();
    assert.deepEqual(await problemOf(response), [500, "internal-error"]);
    assert.doesNotMatch(text, /Globex|srv/);
    assert.match(text, /TypeError/);
  });

  test("a body that is not JSON, or data that cannot be read, quotes nothing of it", async () => {
    const secret = "Globex-4711";
    const broken = await postJson(running.server, "/v1/render", `{ "report": "${secret}" `);
    assert.doesNotMatch(await broken.text(), /Globex/);
    const data = {
      ...invoice(),
      report: {
        schemaVersion: 1,
        title: "T",
        sections: [{ blocks: [{ type: "table", data: "rows" }] }],
      },
      data: [{ name: "rows", format: "json", content: `[{"a": "${secret}"}, {"a": ` }],
    };
    const unreadable = await postJson(running.server, "/v1/render", data);
    const text = await unreadable.text();
    assert.equal(unreadable.status, 422);
    assert.doesNotMatch(text, /Globex/);
  });
});

suite("renders in turn", () => {
  test("a second render waits until the first has finished", async () => {
    const running = await started();
    const order: string[] = [];
    let finish: () => void = () => undefined;
    running.engine.print = () => {
      order.push("print");
      return order.length === 1
        ? new Promise(
            (resolve) =>
              (finish = () => {
                resolve(FAKE_PDF);
              }),
          )
        : Promise.resolve(FAKE_PDF);
    };
    try {
      const first = postJson(running.server, "/v1/render", invoice());
      const second = postJson(running.server, "/v1/render", invoice());
      // the first prints and holds the one slot, the second waits for it
      await waiting(running, 1);
      await waitFor("the first print", () => order.length > 0);
      assert.deepEqual(order, ["print"]);
      finish();
      const answers = await Promise.all([first, second]);
      assert.deepEqual(
        answers.map(({ status }) => status),
        [200, 200],
      );
      assert.deepEqual(order, ["print", "print"]);
    } finally {
      await running.server.close();
    }
  });
});

/** What starting with `env` writes and returns, when it does not start. */
async function refused(env: NodeJS.ProcessEnv): Promise<[unknown, string]> {
  let stderr = "";
  const result = await startServer({
    env,
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  return [result, stderr];
}

suite("the start", () => {
  test("does not start on a wrong setting, exit code 2", async () => {
    const [code, stderr] = await refused({ PAGESTONE_SERVER_PORT: "http" });
    assert.equal(code, 2);
    // a JSON line, as standard error here is no terminal
    const [, problem] = stderr
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as { msg: string });
    assert.equal(
      problem?.msg,
      'PAGESTONE_SERVER_PORT: "http" is not a whole number from 1 to 65535.',
    );
  });

  test("knows which addresses are loopback", () => {
    for (const host of ["127.0.0.1", "127.8.0.1", "::1", "localhost", "::ffff:127.0.0.1"]) {
      assert.ok(isLoopback(host), host);
    }
    for (const host of ["0.0.0.0", "::", "10.0.0.1", "reports.internal", "localhost.example"]) {
      assert.ok(!isLoopback(host), host);
    }
  });

  test("does not start on a port in use, exit code 1", async () => {
    const first = await started();
    const port = new URL(first.server.url).port;
    const [code, stderr] = await refused({ PAGESTONE_SERVER_PORT: port });
    await first.server.close();
    assert.equal(code, 1);
    assert.match(stderr, /EADDRINUSE/);
  });
});

suite("the start without sign-in", () => {
  test("refuses an address beyond loopback without sign-in, unless the operator allows it", async () => {
    const [code, stderr] = await refused({ PAGESTONE_SERVER_HOST: "0.0.0.0" });
    assert.equal(code, 2);
    assert.match(stderr, /no sign-in/);
    const open = await started({
      PAGESTONE_SERVER_HOST: "0.0.0.0",
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true",
      PAGESTONE_LOG_FORMAT: "json",
      // the warning comes at every level but off
      PAGESTONE_LOG_LEVEL: "error",
    });
    await open.server.close();
    // allowed, it says so at the start, and the started line names no sign-in
    const lines = linesOf(open);
    const warning = lines.find(({ event }) => event === "no_sign_in");
    assert.ok(warning);
    assert.equal(warning.level, "warn");
    assert.equal(warning.host, "0.0.0.0");
    assert.equal(lines.find(({ msg }) => msg === "started")?.auth, "none");
  });

  test("says nothing of sign-in on loopback", async () => {
    const loopback = await started({ PAGESTONE_LOG_FORMAT: "json" });
    await loopback.server.close();
    assert.equal(
      linesOf(loopback).find(({ event }) => event === "no_sign_in"),
      undefined,
    );
    assert.equal(linesOf(loopback).find(({ msg }) => msg === "started")?.auth, "none");
  });
});

suite("the browser", () => {
  test("is not ready until its browser started, and stops when the browser does not", async () => {
    const engine = fakeEngine();
    let fail: (error: Error) => void = () => undefined;
    engine.start = () => new Promise((_resolve, reject) => (fail = reject));
    const server = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort() },
      stderr: { write: () => true },
      engine,
    });
    assert.ok(typeof server !== "number");
    const live = await fetch(new URL("/healthz", server.url));
    assert.equal(live.status, 200);
    const notReady = await fetch(new URL("/readyz", server.url));
    assert.deepEqual(await problemOf(notReady), [503, "not-ready"]);
    fail(new PdfEngineError("browser-launch", "Chromium did not start."));
    await assert.rejects(server.ready, /Chromium did not start/);
    assert.ok(engine.closed);
  });

  test("is not ready while the engine is stuck, and ready again once it is not", async () => {
    const engine = fakeEngine();
    let stuck = false;
    engine.stuck = () => stuck;
    const { server } = await started({}, engine);
    try {
      const readyz = () => fetch(new URL("/readyz", server.url));
      assert.equal((await readyz()).status, 200);
      stuck = true;
      const notReady = await readyz();
      const body = (await notReady.clone().json()) as { detail: string };
      assert.deepEqual(await problemOf(notReady), [503, "not-ready"]);
      assert.equal(body.detail, "The browser has work that ran past its time limit.");
      stuck = false;
      assert.equal((await readyz()).status, 200);
    } finally {
      await server.close();
    }
  });
});

test("names the layers of the browser's sandbox on the ready line, and unknown when they cannot be read", async () => {
  const reduced = fakeEngine();
  reduced.sandboxLayers = () => Promise.resolve("setuid");
  const failing = fakeEngine();
  failing.sandboxLayers = () => Promise.reject(new Error("no renderer"));
  for (const [engine, sandbox] of [
    [reduced, "setuid"],
    [failing, "unknown"],
  ] as const) {
    const running = await started({ PAGESTONE_LOG_FORMAT: "json" }, engine);
    await running.server.close();
    const ready = linesOf(running).find(({ msg }) => String(msg).startsWith("ready:"));
    assert.equal(ready?.sandbox, sandbox);
  }
});

test("does not start with a branding value its rules refuse, exit code 2, and names the variable", async () => {
  const [code, stderr] = await refused({ PAGESTONE_BRANDING_DOCS_URL: "docs.example" });
  assert.equal(code, 2);
  assert.match(stderr, /settings-invalid/);
  assert.match(stderr, /PAGESTONE_BRANDING_DOCS_URL: The branding setting docsUrl must be/);
});

test("serves its OpenAPI document under the name of the configuration file", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-branding-config-"));
  try {
    const config = join(folder, "config.json");
    writeFileSync(config, JSON.stringify({ branding: { name: "Acme Reports" } }));
    const running = await started({ PAGESTONE_CONFIG: config });
    try {
      const response = await fetch(new URL("/v1/openapi.json", running.server.url));
      const document = (await response.json()) as { info: { title: string } };
      assert.equal(document.info.title, "Acme Reports");
    } finally {
      await running.server.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("does not start with a logo file it cannot read, exit code 2", async () => {
  const [code, stderr] = await refused({ PAGESTONE_BRANDING_LOGO: "/nonexistent/logo.png" });
  assert.equal(code, 2);
  assert.match(stderr, /The branding setting logo names a file that cannot be read/);
  assert.doesNotMatch(stderr, /nonexistent/);
});
