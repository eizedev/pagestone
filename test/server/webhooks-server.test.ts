// The webhooks on the REST server (#36): off by default, a server with them on and no usable key
// does not start, nor one without sign-in beyond loopback whose webhooks may reach any host. The
// Webhook-Url header is checked before a job is created, the job's status shows its webhook
// without the address, and the public keys are served where webhooks are on.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { startServer } from "../../src/server/start.ts";
import { endpointIdOf } from "../../src/server/webhooks/keys.ts";
import { fakeEngine, freePort, invoice, problemOf, started, type Started } from "./helpers.ts";
import { messageConforms, type Document } from "./contract-helpers.ts";
import { receiver } from "./webhook-helpers.ts";
import { waitFor } from "../wait.ts";
import { holdPrints, status, until, type Status } from "./jobs-helpers.ts";

const dir = mkdtempSync(join(tmpdir(), "pagestone-webhooks-server-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
});

const KEY = join(dir, "key.pem");
writeFileSync(
  KEY,
  generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }),
);

/** Creates a job of the invoice with `webhook` as its Webhook-Url header. */
function createWith(running: Started, webhook: string): Promise<Response> {
  return fetch(new URL("/v1/jobs", running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", "webhook-url": webhook },
    body: JSON.stringify(invoice()),
  });
}

/** The server's OpenAPI document. */
async function documentOf(running: Started): Promise<Document> {
  return (await (await fetch(new URL("/v1/openapi.json", running.server.url))).json()) as Document;
}

/** The paths of the server's OpenAPI document. */
const paths = async (running: Started): Promise<string[]> =>
  Object.keys((await documentOf(running)).paths);

test("without webhooks, a job that names one gets 422, and there are no keys", async () => {
  const running = await started();
  try {
    const answer = await createWith(running, "https://hooks.example.com/");
    assert.deepEqual(await problemOf(answer), [422, "webhooks-off"]);
    const keys = await fetch(new URL("/v1/webhook-keys", running.server.url));
    assert.deepEqual(await problemOf(keys), [404, "not-found"]);
    const document = await documentOf(running);
    assert.ok(!Object.keys(document.paths).includes("/v1/webhook-keys"));
    assert.equal(document.webhooks, undefined);
    assert.match(running.stderr, /"webhooks":"off"/);
  } finally {
    await running.server.close();
  }
});

test("with webhooks on and no usable key, the server does not start", async () => {
  const cases: [NodeJS.ProcessEnv, RegExp][] = [
    [{}, /webhooks\.keyFiles names no key/],
    [{ PAGESTONE_WEBHOOKS_KEY_FILES: join(dir, "none.pem") }, /entry 1: the file cannot be read/],
  ];
  for (const [env, message] of cases) {
    let stderr = "";
    const code = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort(), PAGESTONE_WEBHOOKS_ENABLED: "true", ...env },
      stderr: { write: (text: string) => (stderr += text) },
      engine: fakeEngine(),
    });
    assert.equal(code, 2);
    assert.match(stderr, message);
  }
});

/** A server with webhooks on, signing with KEY, and `env` over that. */
const withWebhooks = (env: NodeJS.ProcessEnv = {}) =>
  started({ PAGESTONE_WEBHOOKS_ENABLED: "true", PAGESTONE_WEBHOOKS_KEY_FILES: KEY, ...env });

/** Beyond loopback, allowed without sign-in. */
const OPEN = { PAGESTONE_SERVER_HOST: "0.0.0.0", PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true" };

/** Starts a server with webhooks on, signing with KEY, and `env` over that; its code and stderr. */
async function refusedWith(env: NodeJS.ProcessEnv): Promise<[unknown, string]> {
  let stderr = "";
  const result = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_WEBHOOKS_ENABLED: "true",
      PAGESTONE_WEBHOOKS_KEY_FILES: KEY,
      PAGESTONE_LOG_FORMAT: "text",
      ...env,
    },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  // a server that started anyway must not outlive the test
  if (typeof result !== "number") await result.close();
  return [result, stderr];
}

test("without sign-in beyond loopback, webhooks to any host do not start the server", async () => {
  const [code, stderr] = await refusedWith(OPEN);
  assert.equal(code, 2);
  assert.match(
    stderr,
    /The server does not start: webhooks are on without sign-in, and 0\.0\.0\.0/,
  );
  // both ways out, each with its page
  assert.match(
    stderr,
    /webhooks\.allowedHosts \(https:\/\/pagestone\.dev\/reference\/webhooks\/#settings\)/,
  );
  assert.match(
    stderr,
    /auth\.tokens or auth\.issuers \(https:\/\/pagestone\.dev\/reference\/tokens\/\)\./,
  );
});

test("a list of only separators is no list, and without docs links the ways out stay", async () => {
  const [code, stderr] = await refusedWith({
    ...OPEN,
    PAGESTONE_WEBHOOKS_ALLOWED_HOSTS: " , ",
    PAGESTONE_BRANDING_DOCS_URL: "none",
  });
  assert.equal(code, 2);
  assert.match(
    stderr,
    /List the hosts that receive webhooks in webhooks\.allowedHosts, or set auth\.tokens or auth\.issuers\./,
  );
  assert.doesNotMatch(stderr, /https:/);
});

test("with a list of hosts, with sign-in or on loopback, webhooks start as before", async () => {
  const config = join(dir, "tokens.json");
  const sha256 = tokenHash(newToken()).toString("base64url");
  writeFileSync(
    config,
    JSON.stringify({ auth: { tokens: [{ name: "app", sha256, scopes: ["render"] }] } }),
  );
  for (const env of [
    { ...OPEN, PAGESTONE_WEBHOOKS_ALLOWED_HOSTS: "hooks.example.com" },
    { PAGESTONE_SERVER_HOST: "0.0.0.0", PAGESTONE_CONFIG: config },
    { PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true" },
  ]) {
    const running = await withWebhooks(env);
    await running.server.close();
    assert.match(running.stderr, /"webhooks":"on"/);
  }
});

test("serves the public keys, open to every caller, and lists them", async () => {
  const running = await withWebhooks();
  try {
    const answer = await fetch(new URL("/v1/webhook-keys", running.server.url));
    assert.equal(answer.status, 200);
    const { keys } = (await answer.json()) as { keys: string[] };
    assert.equal(keys.length, 1);
    assert.match(keys[0] ?? "", /^whpk_[A-Za-z0-9+/]{43}=$/);
    assert.ok((await paths(running)).includes("/v1/webhook-keys"));
    assert.match(running.stderr, /"webhooks":"on"/);
  } finally {
    await running.server.close();
  }
});

test("refuses a webhook address it never sends to, before the job is created", async () => {
  const running = await withWebhooks({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  // the job never finishes, so no webhook goes to the network
  holdPrints(running.engine);
  try {
    for (const address of [
      "http://hooks.example.com/",
      "https://user:secret@hooks.example.com/",
      "https://10.0.0.1/",
      "https://[::ffff:169.254.169.254]/",
      // 127.0.0.1 as one number, which an address's parser reads as IPv4
      "https://2130706433/",
      `https://hooks.example.com/${"x".repeat(2048)}`,
      "not an address",
      // without a list of hosts, no port but 443: a job's status would tell which ports answer
      "https://hooks.example.com:8443/",
      "https://hooks.example.com:22/",
    ]) {
      assert.deepEqual(await problemOf(await createWith(running, address)), [
        422,
        "webhook-invalid",
      ]);
    }
    // the one job the caller may hold is still free; 443 written out is no other port
    const answer = await createWith(running, "https://hooks.example.com:443/");
    assert.equal(answer.status, 202);
  } finally {
    await running.server.close();
  }
});

test("with a list of hosts, only those hosts, on any port", async () => {
  const running = await withWebhooks({ PAGESTONE_WEBHOOKS_ALLOWED_HOSTS: "hooks.example.com" });
  holdPrints(running.engine);
  try {
    const other = await createWith(running, "https://other.example.com/");
    assert.deepEqual(await problemOf(other), [422, "webhook-host-not-allowed"]);
    const otherPort = await createWith(running, "https://other.example.com:8443/");
    assert.deepEqual(await problemOf(otherPort), [422, "webhook-host-not-allowed"]);
    // in any case, and with the trailing dot of a fully qualified name
    assert.equal((await createWith(running, "https://HOOKS.example.com./pdf")).status, 202);
    // the operator vouches for a listed host, so its ports are theirs to choose
    assert.equal((await createWith(running, "https://hooks.example.com:8443/pdf")).status, 202);
  } finally {
    await running.server.close();
  }
});

test("a job's status shows its webhook without the address; a cancelled job sends none", async () => {
  const running = await withWebhooks();
  const held = holdPrints(running.engine);
  const address = "https://hooks.example.com/pdf?token=s3cret";
  try {
    const answer = await createWith(running, address);
    const created = (await answer.json()) as Status & { webhook: object };
    const webhook = { endpointId: endpointIdOf(address), state: "pending", attempts: 0 };
    assert.deepEqual(created.webhook, webhook);
    await held.printing();
    const asked = (await (await status(running, created.id)).json()) as { webhook: object };
    assert.deepEqual(asked.webhook, webhook);
    assert.ok(!JSON.stringify(asked).includes("s3cret"));
    await fetch(new URL(`/v1/jobs/${created.id}`, running.server.url), { method: "DELETE" });
    await until(running, created.id, "cancelled");
    const cancelled = (await (await status(running, created.id)).json()) as { webhook: object };
    assert.deepEqual(cancelled.webhook, { ...webhook, state: "skipped" });
    // nothing of the address but its host reaches the log
    assert.ok(!running.stderr.includes("s3cret"));
  } finally {
    await running.server.close();
  }
});

test("a job that succeeds delivers its webhook, and its status says so", async () => {
  const hooks = await receiver();
  let stderr = "";
  const server = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1",
      PAGESTONE_WEBHOOKS_ENABLED: "true",
      PAGESTONE_WEBHOOKS_KEY_FILES: KEY,
      PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example.com/",
    },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
    webhookMeans: hooks.means(),
  });
  assert.notEqual(typeof server, "number", stderr);
  const running = { server, stderr: "", engine: fakeEngine() } as unknown as Started;
  try {
    await running.server.ready;
    const answer = await createWith(running, "https://hooks.example.com/pdf");
    const { id } = (await answer.json()) as Status;
    await until(running, id, "succeeded");
    const webhook = await waitFor("the webhook delivered", async () => {
      const { webhook: shown } = (await (await status(running, id)).json()) as {
        webhook: { state?: string };
      };
      return shown.state === "delivered" && shown;
    });
    assert.deepEqual(webhook, {
      endpointId: endpointIdOf("https://hooks.example.com/pdf"),
      state: "delivered",
      attempts: 1,
    });
    const [received] = hooks.received;
    assert.ok(received !== undefined);
    messageConforms(await documentOf(running), "jobFinished", received);
    const message = JSON.parse(received.body) as { data: { status: string } };
    assert.equal(message.data.status, `https://reports.example.com/v1/jobs/${id}`);
    assert.match(stderr, /"event":"webhook".*"host":"hooks.example.com"/);
  } finally {
    await running.server.close();
    hooks.close();
  }
});
