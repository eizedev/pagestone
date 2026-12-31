// Sign-in with static API tokens, as a caller meets it: which routes need a token and which
// scope, the answers 401 and 403 with their WWW-Authenticate, an expired token, a token in the
// address, whose jobs a caller sees, and what the start says. The print engine is a fake (helpers.ts).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { invoice, lineOf, linesOf, problemOf, started, type Started } from "./helpers.ts";

const folder = mkdtempSync(join(tmpdir(), "pagestone-auth-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** A configuration file with `tokens` as auth.tokens, and its path. */
function configWith(tokens: unknown, file = "config.json"): string {
  const path = join(folder, file);
  writeFileSync(path, JSON.stringify({ auth: { tokens } }));
  return path;
}

const sha256 = (token: string) => tokenHash(token).toString("base64url");

/** The tokens the server knows: one for each case a caller can be in. */
const TOKENS = {
  render: newToken(),
  renewed: newToken(),
  none: newToken(),
  old: newToken(),
  last: newToken(),
};

/** Sends the invoice to `path` with `headers`. */
function post(running: Started, path: string, headers: Record<string, string> = {}) {
  return fetch(new URL(path, running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(invoice()),
  });
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** The server with TOKENS, which the first three suites share. */
let running: Started;

before(async () => {
  const config = configWith([
    { name: "reports", sha256: sha256(TOKENS.render), scopes: ["render"] },
    { name: "new", owner: "reports", sha256: sha256(TOKENS.renewed), scopes: ["user"] },
    { name: "no-scope", sha256: sha256(TOKENS.none), scopes: [] },
    { name: "old", sha256: sha256(TOKENS.old), scopes: ["render"], expires: "2000-01-31" },
    { name: "last", sha256: sha256(TOKENS.last), scopes: ["render"], expires: "2999-12-31" },
  ]);
  running = await started({ PAGESTONE_CONFIG: config, PAGESTONE_LOG_FORMAT: "json" });
});
after(() => running.server.close());

test("a server with tokens checks the Origin before the sign-in", async () => {
  const origin = { origin: "https://attacker.example" };
  // without a token too, so a page learns nothing of the sign-in
  for (const headers of [origin, { ...origin, ...bearer(TOKENS.render) }]) {
    assert.deepEqual(await problemOf(await post(running, "/v1/validate", headers)), [
      403,
      "origin-refused",
    ]);
  }
});

suite("a server with tokens lets through", () => {
  test("renders and validates with a token that has the scope render", async () => {
    for (const path of ["/v1/render", "/v1/validate"]) {
      const response = await post(running, path, bearer(TOKENS.render));
      assert.equal(response.status, 200, path);
      await response.arrayBuffer();
    }
  });

  test("takes the token of any entry, the last one too, before its last day", async () => {
    const response = await post(running, "/v1/validate", bearer(TOKENS.last));
    assert.equal(response.status, 200);
  });

  test("takes the scheme in any case", async () => {
    const response = await post(running, "/v1/validate", {
      authorization: `bearer ${TOKENS.render}`,
    });
    assert.equal(response.status, 200);
  });

  test("keeps the health routes, the OpenAPI document and the schemas open", async () => {
    for (const path of [
      "/healthz",
      "/readyz",
      "/v1/openapi.json",
      "/v1/schemas/",
      "/v1/schemas/report-1.json",
    ]) {
      const response = await fetch(new URL(path, running.server.url));
      assert.equal(response.status, 200, path);
      await response.arrayBuffer();
    }
  });
});

suite("a server with tokens tells", () => {
  test("warns of the expired token at the start, by its name and never its hash", () => {
    const expired = linesOf(running).filter((line) => line.event === "token_expired");
    assert.deepEqual(
      expired.map(({ level, token }) => [level, token]),
      [["warn", "old"]],
    );
    assert.match(String(expired[0]?.msg), /The token "old" expired after 2000-01-31; it gets 401/);
  });

  test("names the token of each request by its name, a 403's too, never the token or its hash", async () => {
    const lines = [];
    for (const token of [TOKENS.render, TOKENS.renewed, TOKENS.none]) {
      const response = await post(running, "/v1/validate", bearer(token));
      await response.arrayBuffer();
      lines.push(await lineOf(running, response));
    }
    assert.deepEqual(
      lines.map(({ route, status, token, level }) => [route, status, token, level]),
      [
        ["POST /v1/validate", 200, "reports", "info"],
        // not its owner: the operator looks for the token that was used
        ["POST /v1/validate", 200, "new", "info"],
        ["POST /v1/validate", 403, "no-scope", "warn"],
      ],
    );
    for (const secret of Object.values(TOKENS).flatMap((token) => [token, sha256(token)])) {
      assert.ok(!running.stderr.includes(secret));
    }
  });
});

suite("the OpenAPI document of a server with tokens", () => {
  test("names the token on the routes with a scope, and on no open route", async () => {
    const response = await fetch(new URL("/v1/openapi.json", running.server.url));
    const document = (await response.json()) as {
      paths: Record<string, Record<string, { security?: unknown }>>;
      components: { securitySchemes?: unknown };
    };
    assert.deepEqual(document.components.securitySchemes, {
      bearer: { type: "http", scheme: "bearer" },
    });
    for (const [path, method] of [
      ["/v1/render", "post"],
      ["/v1/validate", "post"],
      ["/v1/jobs", "post"],
      ["/v1/jobs/{id}", "get"],
      ["/v1/jobs/{id}", "delete"],
      ["/v1/jobs/{id}/result", "get"],
    ] as const) {
      assert.deepEqual(document.paths[path]?.[method]?.security, [{ bearer: ["render"] }], path);
    }
    for (const path of [
      "/healthz",
      "/readyz",
      "/v1/openapi.json",
      "/v1/schemas/",
      "/v1/schemas/{file}",
    ]) {
      assert.equal(document.paths[path]?.get?.security, undefined, path);
    }
  });
});

suite("a server with tokens refuses", () => {
  test("answers 401 without a token, with WWW-Authenticate Bearer", async () => {
    for (const path of ["/v1/render", "/v1/validate", "/mcp"]) {
      const response = await post(running, path);
      assert.equal(response.headers.get("www-authenticate"), "Bearer", path);
      assert.deepEqual(await problemOf(response), [401, "sign-in-required"], path);
    }
  });

  test("answers an expired token as it answers an unknown one, over MCP too", async () => {
    const answers = [];
    for (const [path, authorization] of [
      ["/v1/render", bearer(TOKENS.old)],
      ["/v1/render", bearer(newToken())],
      ["/v1/render", { authorization: "Basic eDp5" }],
      ["/mcp", bearer(TOKENS.old)],
      ["/mcp", bearer(newToken())],
    ] as const) {
      const response = await post(running, path, authorization);
      assert.equal(response.headers.get("www-authenticate"), 'Bearer error="invalid_token"');
      // each answer carries its own request's id; the rest must be the same
      const { requestId, ...body } = (await response.json()) as Record<string, unknown>;
      assert.equal(typeof requestId, "string");
      answers.push([response.status, body]);
    }
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    assert.ok(answers.every(([status]) => status === 401));
    assert.equal((answers[0]?.[1] as { code: string }).code, "sign-in-required");
  });

  test("answers 403 to a token without the scope, and names the scope", async () => {
    for (const path of ["/v1/render", "/v1/validate", "/mcp"]) {
      const response = await post(running, path, bearer(TOKENS.none));
      assert.equal(
        response.headers.get("www-authenticate"),
        'Bearer error="insufficient_scope", scope="render"',
      );
      const text = await response.text();
      // the answer names neither the token nor its hash
      assert.ok(!text.includes(TOKENS.none) && !text.includes(sha256(TOKENS.none)));
      const body = JSON.parse(text) as { status: number; code: string; scope: string };
      assert.deepEqual([body.status, body.code, body.scope], [403, "insufficient-scope", "render"]);
    }
  });
});

suite("the jobs of a server with tokens", () => {
  test("belong to the token that created them: another token gets 404 for each", async () => {
    const created = await post(running, "/v1/jobs", bearer(TOKENS.render));
    assert.equal(created.status, 202);
    await created.arrayBuffer();
    const job = new URL(created.headers.get("location") ?? "", running.server.url);
    const result = new URL(`${job.pathname}/result`, running.server.url);
    const asks: [URL, string][] = [
      [job, "GET"],
      [result, "GET"],
      [job, "DELETE"],
    ];
    for (const [url, method] of asks) {
      const other = await fetch(url, { method, headers: bearer(TOKENS.last) });
      assert.deepEqual(await problemOf(other), [404, "job-not-found"], `${method} ${url.pathname}`);
    }
    // the token itself, and the one that replaces it: its entry names the same owner
    for (const token of [TOKENS.render, TOKENS.renewed]) {
      const own = await fetch(job, { headers: bearer(token) });
      assert.equal(own.status, 200);
      await own.arrayBuffer();
    }
  });

  test("need a token with the scope render", async () => {
    const none = await post(running, "/v1/jobs");
    assert.deepEqual(await problemOf(none), [401, "sign-in-required"]);
    const scopeless = await post(running, "/v1/jobs", bearer(TOKENS.none));
    assert.deepEqual(await problemOf(scopeless), [403, "insufficient-scope"]);
  });
});

suite("the reports of a server with tokens", () => {
  test("are listed only for a token with the scope render", async () => {
    const list = (headers: Record<string, string>) =>
      fetch(new URL("/v1/reports", running.server.url), { headers });
    assert.deepEqual(await problemOf(await list({})), [401, "sign-in-required"]);
    assert.deepEqual(await problemOf(await list(bearer(TOKENS.none))), [403, "insufficient-scope"]);
    assert.deepEqual(await (await list(bearer(TOKENS.render))).json(), { reports: [] });
  });
});

suite("a token in the address", () => {
  test("is refused on every route, with or without sign-in", async () => {
    const config = configWith(
      [{ name: "reports", sha256: sha256(TOKENS.render), scopes: ["render"] }],
      "query.json",
    );
    for (const env of [{}, { PAGESTONE_CONFIG: config }]) {
      const running = await started({ ...env, PAGESTONE_LOG_FORMAT: "json" });
      try {
        for (const path of ["/healthz", `/v1/render`]) {
          const response = await fetch(
            new URL(`${path}?access_token=${TOKENS.render}`, running.server.url),
            {
              method: path === "/healthz" ? "GET" : "POST",
            },
          );
          assert.equal(response.headers.get("www-authenticate"), 'Bearer error="invalid_request"');
          assert.deepEqual(await problemOf(response), [400, "request-syntax"], path);
          // refused before a route: no route on the line, and nothing of the address
          const line = await lineOf(running, response);
          assert.deepEqual(
            [line.event, line.level, line.route, line.reason],
            ["refused", "warn", undefined, "bad_request"],
          );
          assert.ok(!running.stderr.includes(TOKENS.render));
        }
      } finally {
        await running.server.close();
      }
    }
  });
});

suite("the start with tokens", () => {
  test("an empty list of tokens lets no caller render", async () => {
    const running = await started({ PAGESTONE_CONFIG: configWith([], "empty.json") });
    try {
      assert.deepEqual(await problemOf(await post(running, "/v1/render")), [
        401,
        "sign-in-required",
      ]);
    } finally {
      await running.server.close();
    }
  });

  test("listens beyond loopback once tokens are set, and still asks for one", async () => {
    const config = configWith(
      [{ name: "reports", sha256: sha256(TOKENS.render), scopes: ["render"] }],
      "open.json",
    );
    const running = await started({ PAGESTONE_CONFIG: config, PAGESTONE_SERVER_HOST: "0.0.0.0" });
    try {
      assert.doesNotMatch(running.stderr, /does not start/);
      // asked on loopback: a Host naming all addresses names no server (rest-api.md#host-and-origin)
      const url = new URL("/v1/validate", running.server.url);
      url.hostname = "127.0.0.1";
      const sent = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
      assert.deepEqual(await problemOf(await fetch(url, sent)), [401, "sign-in-required"]);
    } finally {
      await running.server.close();
    }
  });

  test("tokens win over server.allowUnauthenticated", async () => {
    const config = configWith([], "allow.json");
    const running = await started({
      PAGESTONE_CONFIG: config,
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true",
    });
    try {
      assert.deepEqual(await problemOf(await post(running, "/v1/validate")), [
        401,
        "sign-in-required",
      ]);
    } finally {
      await running.server.close();
    }
  });
});
