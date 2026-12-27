// Sign-in with an OpenID Connect issuer's access tokens, as a caller and an operator meet it on a
// running server: the scopes its groups map to, a static token beside it, the 503 of an issuer not
// read yet with what /readyz says, jobs that stay with issuer and subject, the log line, the
// OpenAPI document and the start's refusal of plain http. The issuers are local, on loopback.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { newToken, tokenHash } from "../../../src/engine/index.ts";
import { authOf, callerOf, ownerOf } from "../../../src/server/auth/sign-in.ts";
import { startServer } from "../../../src/server/index.ts";
import { conformsTo, type Document } from "../contract-helpers.ts";
import { waitFor } from "../../wait.ts";
import { freePort, invoice, lineOf, problemOf, started, type Started } from "../helpers.ts";
import { issuerKey, startIssuer, type LocalIssuer } from "./issuer.ts";

const folder = mkdtempSync(join(tmpdir(), "pagestone-oidc-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** A configuration file with `auth`, and its path. */
function configWith(auth: object, file: string): string {
  const path = join(folder, file);
  writeFileSync(path, JSON.stringify({ auth }));
  return path;
}

/** An entry of auth.issuers for `local`, mapping the group report-writers to render. */
const entryOf = (local: LocalIssuer) => ({
  issuer: local.issuer,
  audience: "pagestone",
  scopes: { claim: "groups", map: { "report-writers": ["render"] } },
});

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Sends the invoice to `path` with `headers`. */
function post(running: Started, path: string, headers: Record<string, string> = {}) {
  return fetch(new URL(path, running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(invoice()),
  });
}

/** Waits until /readyz is ready with `notLoaded` issuers not loaded, and gives its answer. */
function readyWith(running: Started, notLoaded: number): Promise<Response> {
  return waitFor(`/readyz ready with ${String(notLoaded)} issuers not loaded`, async () => {
    const response = await fetch(new URL("/readyz", running.server.url));
    const body = (await response.clone().json()) as { issuersNotLoaded?: number };
    return response.ok && (body.issuersNotLoaded ?? 0) === notLoaded && response;
  });
}

const STATIC = newToken();

let up: LocalIssuer;
let down: LocalIssuer;
let running: Started;

before(async () => {
  [up, down] = [await startIssuer("up"), await startIssuer("down")];
  // its metadata names another issuer, so its keys are never read
  down.metadata = { issuer: "https://another.example/", jwks_uri: `${down.issuer}jwks/` };
  const config = configWith(
    {
      tokens: [
        { name: "reports", sha256: tokenHash(STATIC).toString("base64url"), scopes: ["render"] },
      ],
      issuers: [entryOf(up), entryOf(down)],
      allowInsecureIssuers: true,
    },
    "both.json",
  );
  running = await started({ PAGESTONE_CONFIG: config, PAGESTONE_LOG_FORMAT: "json" });
  await readyWith(running, 1);
});
after(async () => {
  await running.server.close();
  await Promise.all([up.close(), down.close()]);
});

suite("a server with an issuer", () => {
  test("renders with an issuer's token whose groups map to render, and with a static token", async () => {
    for (const headers of [bearer(await up.sign({ groups: ["report-writers"] })), bearer(STATIC)]) {
      const response = await post(running, "/v1/validate", headers);
      assert.equal(response.status, 200);
      await response.arrayBuffer();
    }
  });

  test("answers 403 to a token whose groups map to no scope, and 401 to a forged one", async () => {
    const scopeless = await post(
      running,
      "/v1/validate",
      bearer(await up.sign({ groups: ["staff"] })),
    );
    assert.deepEqual(await problemOf(scopeless), [403, "insufficient-scope"]);
    const forged = await post(running, "/v1/validate", bearer(await up.sign({ aud: "another" })));
    assert.deepEqual(await problemOf(forged), [401, "sign-in-required"]);
    assert.equal(
      forged.headers.get("www-authenticate"),
      `Bearer error="invalid_token", resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", running.server.url).href}"`,
    );
  });

  test("answers 503 with Retry-After for an issuer not read yet, and stays ready", async () => {
    const response = await post(running, "/v1/validate", bearer(await down.sign()));
    assert.equal(response.headers.get("retry-after"), "30");
    const answer = await fetch(new URL("/v1/openapi.json", running.server.url));
    await conformsTo((await answer.json()) as Document, "post", "/v1/validate", response.clone());
    assert.deepEqual(await problemOf(response), [503, "sign-in-unavailable"]);
    const ready = await readyWith(running, 1);
    assert.equal(JSON.stringify(await ready.json()).includes(down.issuer), false);
    assert.match(running.stderr, /"event":"issuer_unavailable"/);
  });
});

suite("what a server with an issuer keeps and tells", () => {
  test("keeps a job with its issuer and subject: another subject gets 404", async () => {
    const own = bearer(await up.sign({ groups: ["report-writers"], sub: "alice" }));
    const created = await post(running, "/v1/jobs", own);
    assert.equal(created.status, 202);
    await created.arrayBuffer();
    const job = new URL(created.headers.get("location") ?? "", running.server.url);
    const other = bearer(await up.sign({ groups: ["report-writers"], sub: "bob" }));
    assert.deepEqual(await problemOf(await fetch(job, { headers: other })), [404, "job-not-found"]);
    const mine = await fetch(job, { headers: own });
    assert.equal(mine.status, 200);
    await mine.arrayBuffer();
  });

  test("names the issuer and the subject on the request's line, never the token", async () => {
    const token = await up.sign({ groups: ["report-writers"], sub: "carol" });
    const response = await post(running, "/v1/validate", bearer(token));
    await response.arrayBuffer();
    const line = await lineOf(running, response);
    assert.equal(line.issuer, up.issuer);
    assert.equal(line.subject, "carol");
    assert.ok(!running.stderr.includes(token));
  });
});

suite("what the log says of a token a server with an issuer refused", () => {
  test("logs why it refused a token, such as its audience, and never the token", async () => {
    const token = await up.sign({ groups: ["report-writers"], aud: "another" });
    const response = await post(running, "/v1/validate", bearer(token));
    assert.deepEqual(await problemOf(response), [401, "sign-in-required"]);
    const line = await lineOf(running, response);
    assert.equal(line.authReason, "audience");
    assert.ok(!running.stderr.includes(token));
  });

  test("names the configured issuer that refused a token, and nothing the token says", async () => {
    const forged = await issuerKey();
    const kid = String(up.keys[0]?.kid);
    const told = { sub: "mallory", groups: ["secret-group"] };
    const elsewhere = "https://elsewhere.example/";
    // each token with the status, the reason and the issuer of its line
    const cases = [
      [await up.sign({ ...told, aud: "another" }), 401, "audience", up.issuer],
      [await up.sign(told, { ...forged, kid }), 401, "signature", up.issuer],
      [await up.sign({ ...told, iss: elsewhere }), 401, "unknown_issuer", undefined],
      [await down.sign(told), 503, undefined, down.issuer],
    ] as const;
    for (const [token, status, reason, issuer] of cases) {
      const response = await post(running, "/v1/validate", bearer(token));
      const answer = await response.text();
      for (const { issuer: name } of [up, down]) {
        assert.ok(!answer.includes(name), "the answer names no issuer");
      }
      const line = await lineOf(running, response);
      assert.deepEqual(
        [line.status, line.authReason, line.issuer, line.subject],
        [status, reason, issuer, undefined],
      );
    }
    for (const text of ["mallory", "secret-group", elsewhere]) {
      assert.ok(!running.stderr.includes(text), text);
    }
  });
});

suite("what the OpenAPI document of a server with an issuer says", () => {
  test("lists 503 for an issuer not read yet in its OpenAPI document", async () => {
    const document = (await (
      await fetch(new URL("/v1/openapi.json", running.server.url))
    ).json()) as {
      paths: Record<string, Record<string, { responses: Record<string, { description: string }> }>>;
    };
    assert.match(
      document.paths["/v1/validate"]?.post?.responses["503"]?.description ?? "",
      /sign-in-unavailable/,
    );
    assert.match(
      document.paths["/v1/render"]?.post?.responses["503"]?.description ?? "",
      /print engine.*sign-in-unavailable/,
    );
    // its Retry-After, required where it is the route's one 503
    type Headers = Record<string, { required: boolean; schema: object }>;
    const header = (path: string) =>
      (document.paths[path]?.post?.responses["503"] as { headers?: Headers } | undefined)
        ?.headers?.["Retry-After"];
    assert.deepEqual(header("/v1/validate"), {
      description: "With sign-in-unavailable: seconds until it is worth sending the request again.",
      required: true,
      schema: { type: "integer", minimum: 1 },
    });
    assert.equal(header("/v1/render")?.required, false);
  });
});

suite("who an issuer's caller is", () => {
  test("takes its turns and owns its jobs as its issuer and subject, not by its address", () => {
    const said = { issuer: up.issuer, subject: "alice" };
    const owner = `oidc:${JSON.stringify([up.issuer, "alice"])}`;
    assert.equal(ownerOf(said), owner);
    assert.equal(callerOf("127.0.0.1", said), owner);
    assert.equal(callerOf("127.0.0.1", { caller: "reports" }), "token:reports");
    assert.equal(callerOf("127.0.0.1", {}), "127.0.0.1");
  });

  test("is named in the started line by the ways callers sign in", () => {
    assert.equal(authOf({ tokens: null, issuers: null }), "none");
    assert.equal(authOf({ tokens: [], issuers: null }), "tokens");
    assert.equal(authOf({ tokens: null, issuers: [] }), "oidc");
    assert.equal(authOf({ tokens: [], issuers: [] }), "tokens+oidc");
  });
});

suite("the start with issuers", () => {
  test("is not ready while no issuer's keys are read", async () => {
    const config = configWith(
      { issuers: [entryOf(down)], allowInsecureIssuers: true },
      "down.json",
    );
    const only = await started({ PAGESTONE_CONFIG: config });
    try {
      await waitFor("the issuer_unavailable line", () =>
        only.stderr.includes("issuer_unavailable"),
      );
      const ready = await fetch(new URL("/readyz", only.server.url));
      const body = (await ready.json()) as { status: number; code: string; detail: string };
      assert.deepEqual([body.status, body.code], [503, "not-ready"]);
      assert.match(body.detail, /No issuer's keys/);
    } finally {
      await only.server.close();
    }
  });

  test("is ready with no issuer's keys read while a static token signs in", async () => {
    const tokens = [
      { name: "reports", sha256: tokenHash(STATIC).toString("base64url"), scopes: [] },
    ];
    const config = configWith(
      { tokens, issuers: [entryOf(down)], allowInsecureIssuers: true },
      "static-and-down.json",
    );
    const both = await started({ PAGESTONE_CONFIG: config });
    try {
      const ready = await readyWith(both, 1);
      assert.deepEqual(await ready.json(), { status: "ready", issuersNotLoaded: 1 });
    } finally {
      await both.server.close();
    }
  });

  test("refuses an issuer on plain http without auth.allowInsecureIssuers", async () => {
    let stderr = "";
    const config = configWith({ issuers: [entryOf(up)] }, "plain.json");
    const code = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort(), PAGESTONE_CONFIG: config },
      stderr: { write: (text: string) => (stderr += text) },
    });
    assert.equal(code, 2);
    assert.match(stderr, /does not use https/);
    assert.equal(up.requests.filter((path) => path.includes("well-known")).length, 1);
  });
});

test("keeps no place for the new jobs of a caller that left while it was signed in", async () => {
  const token = await up.sign({ groups: ["report-writers"], sub: "leaver" });
  const { hostname, port } = new URL(running.server.url);
  const body = JSON.stringify(invoice());
  const head = [
    "POST /v1/jobs HTTP/1.1",
    `Host: ${hostname}`,
    `Authorization: Bearer ${token}`,
    "Content-Type: application/json",
    `Content-Length: ${String(body.length + 1000)}`,
  ].join("\r\n");
  for (let index = 0; index < 20; index += 1) {
    const socket = connect(Number(port), hostname);
    socket.on("error", () => undefined);
    await new Promise<void>((resolve) => {
      socket.once("close", () => {
        resolve();
      });
      socket.write(`${head}\r\n\r\n${body}`, () => {
        socket.destroy();
      });
    });
  }
  // answered only after the requests before it were signed in
  const answer = await post(running, "/v1/validate", bearer(token));
  assert.equal(answer.status, 200);
  await answer.arrayBuffer();
  await waitFor("no place is held", () => running.routes.jobs.receiving === 0);
});
