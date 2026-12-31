// The server as one OAuth protected resource (RFC 9728): its MCP endpoint at server.publicUrl,
// whose metadata names the first issuer, and whose tokens REST takes too, so an issuer needs no
// audience of its own. A 401 points at the metadata.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { startServer } from "../../../src/server/index.ts";
import { call, httpClient } from "../../mcp/client.ts";
import { freePort, invoice, problemOf, started, type Started } from "../helpers.ts";
import { startIssuer, type LocalIssuer } from "./issuer.ts";

const folder = mkdtempSync(join(tmpdir(), "pagestone-resource-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** An issuer entry for `local` without an audience: the resource is its audience. */
const entryOf = (local: LocalIssuer) => ({
  issuer: local.issuer,
  scopes: { claim: "groups", map: { "report-writers": ["render"] } },
});

/** A configuration file with `issuers`, and its path. */
function configWith(issuers: object[], file: string): string {
  const path = join(folder, file);
  writeFileSync(path, JSON.stringify({ auth: { issuers, allowInsecureIssuers: true } }));
  return path;
}

let issuer: LocalIssuer;
let running: Started;
let base: string;

before(async () => {
  issuer = await startIssuer("resource");
  const port = await freePort();
  base = `http://127.0.0.1:${port}/`;
  running = await started({
    PAGESTONE_SERVER_PORT: port,
    PAGESTONE_SERVER_PUBLIC_URL: base,
    PAGESTONE_CONFIG: configWith([entryOf(issuer)], "resource.json"),
  });
});
after(async () => {
  await running.server.close();
  await issuer.close();
});

suite("a server with server.publicUrl and an issuer", () => {
  test("publishes its resource's metadata with the first issuer", async () => {
    const answer = await fetch(new URL("/.well-known/oauth-protected-resource/mcp", base));
    assert.equal(answer.status, 200);
    assert.deepEqual(await answer.json(), {
      resource: `${base}mcp`,
      authorization_servers: [issuer.issuer],
      bearer_methods_supported: ["header"],
      resource_name: "Pagestone",
    });
  });

  test("points a caller without a token at the metadata", async () => {
    const answer = await fetch(new URL("/mcp", base), { method: "POST" });
    assert.equal(answer.status, 401);
    assert.equal(
      answer.headers.get("www-authenticate"),
      `Bearer resource_metadata="${base}.well-known/oauth-protected-resource/mcp"`,
    );
  });

  test("takes a token for its resource on the MCP endpoint and on REST", async () => {
    const token = await issuer.sign({ aud: `${base}mcp`, groups: ["report-writers"] });
    const headers = { authorization: `Bearer ${token}` };
    const client = await httpClient(new URL("/mcp", base), "modern", headers);
    const checked = await call(client, "validate_report", { request: invoice() });
    assert.deepEqual(checked.data, { valid: true });
    await client.close();
    const rest = await fetch(new URL("/v1/validate", base), {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(invoice()),
    });
    assert.equal(rest.status, 200);
    const other = await issuer.sign({ aud: "another", groups: ["report-writers"] });
    const refused = await fetch(new URL("/v1/validate", base), {
      method: "POST",
      headers: { authorization: `Bearer ${other}`, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(refused.status, 401);
  });
});

test("refuses on the MCP endpoint a token of another audience, and one without the scope", async () => {
  const cases: [Record<string, unknown>, number, string][] = [
    [{ aud: "another", groups: ["report-writers"] }, 401, "sign-in-required"],
    [{ aud: `${base}mcp`, groups: ["staff"] }, 403, "insufficient-scope"],
  ];
  for (const [claims, status, code] of cases) {
    const headers = { authorization: `Bearer ${await issuer.sign(claims)}` };
    const answer = await fetch(new URL("/mcp", base), { method: "POST", headers });
    assert.deepEqual(await problemOf(answer), [status, code]);
  }
});

test("names the missing scope in a 403's body, not in the challenge the issuer's client follows", async () => {
  const token = await issuer.sign({ aud: `${base}mcp`, groups: ["staff"] });
  for (const path of ["/mcp", "/v1/validate"]) {
    const answer = await fetch(new URL(path, base), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(answer.status, 403);
    // a client asks the issuer for the scope of the challenge, and the issuer knows none of ours
    assert.equal(
      answer.headers.get("www-authenticate"),
      `Bearer error="insufficient_scope", resource_metadata="${base}.well-known/oauth-protected-resource/mcp"`,
    );
    assert.equal(((await answer.json()) as { scope: string }).scope, "render");
  }
});

test("refuses to start with an issuer without an audience and without server.publicUrl", async () => {
  let stderr = "";
  const code = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_CONFIG: configWith([entryOf(issuer)], "no-audience.json"),
    },
    stderr: { write: (text: string) => (stderr += text) },
  });
  assert.equal(code, 2);
  assert.match(stderr, /has no audience; set its audience, or server.publicUrl/);
});
