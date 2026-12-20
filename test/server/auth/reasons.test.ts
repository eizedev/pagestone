// Why a request did not sign in with a static token, as its log line says it (`authReason`), while
// the answer stays the same for every refused token. The reasons of an issuer's token are in
// issuers.test.ts. The print engine is a fake (helpers.ts).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { newToken, tokenHash } from "../../../src/engine/index.ts";
import { waitFor } from "../../wait.ts";
import { invoice, linesOf, started, type Started } from "../helpers.ts";

const folder = mkdtempSync(join(tmpdir(), "pagestone-auth-reasons-"));
const TOKENS = { valid: newToken(), old: newToken() };
let running: Started;

before(async () => {
  const sha256 = (token: string) => tokenHash(token).toString("base64url");
  const config = join(folder, "config.json");
  const tokens = [
    { name: "reports", sha256: sha256(TOKENS.valid), scopes: ["render"] },
    { name: "old", sha256: sha256(TOKENS.old), scopes: ["render"], expires: "2000-01-31" },
  ];
  writeFileSync(config, JSON.stringify({ auth: { tokens } }));
  running = await started({ PAGESTONE_CONFIG: config, PAGESTONE_LOG_FORMAT: "json" });
});
after(async () => {
  await running.server.close();
  rmSync(folder, { recursive: true, force: true });
});

/** The status, code, authReason and token name of the line of a check sent with `headers`. */
async function sent(headers: Record<string, string>): Promise<unknown[]> {
  const response = await fetch(new URL("/v1/validate", running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(invoice()),
  });
  await response.arrayBuffer();
  const id = response.headers.get("x-request-id");
  const line = await waitFor(`a line for the request ${String(id)}`, () =>
    linesOf(running).find((each) => each.requestId === id),
  );
  return [line.status, line.code, line.authReason, line.token];
}

test("logs why it refused a static token, and never the token", async () => {
  assert.deepEqual(await sent({}), [401, "sign-in-required", "no_token", undefined]);
  assert.deepEqual(await sent({ authorization: "Basic eDp5" }), [
    401,
    "sign-in-required",
    "malformed",
    undefined,
  ]);
  const unknown = newToken();
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  assert.deepEqual(await sent(bearer(unknown)), [
    401,
    "sign-in-required",
    "unknown_token",
    undefined,
  ]);
  // the expired one by its name, to renew it
  assert.deepEqual(await sent(bearer(TOKENS.old)), [401, "sign-in-required", "expired", "old"]);
  assert.ok(!running.stderr.includes(unknown) && !running.stderr.includes(TOKENS.old));
});

test("has no reason on the line of a request that signed in", async () => {
  const [status, , reason] = await sent({ authorization: `Bearer ${TOKENS.valid}` });
  assert.deepEqual([status, reason], [200, undefined]);
});
