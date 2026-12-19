import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { JobRecord, JobWebhook } from "../../src/server/jobs/store.ts";
import { createLog } from "../../src/server/log.ts";
import { endpointIdOf, readKeys, type SigningKey } from "../../src/server/webhooks/keys.ts";
import { Webhooks, type WebhooksOptions } from "../../src/server/webhooks/webhooks.ts";
import { waitFor } from "../wait.ts";
import { receiver, type Receiver } from "./webhook-helpers.ts";

let hooks: Receiver;
let keys: SigningKey[];
const dir = mkdtempSync(join(tmpdir(), "pagestone-webhooks-"));

before(async () => {
  hooks = await receiver();
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(join(dir, "key.pem"), pem);
  keys = await readKeys([join(dir, "key.pem")]);
});

after(() => {
  hooks.close();
  rmSync(dir, { recursive: true, force: true });
});

const ADDRESS = "https://hooks.example.com/pdf?token=s3cret";

/** A finished job of `owner` with a webhook to ADDRESS. */
function job(
  state: JobRecord["state"],
  id = "G7nqkK2v1wq0b8Qy4m3ZrA",
  owner = "anyone",
): JobRecord {
  return {
    id,
    owner,
    state,
    createdAt: 0,
    finishedAt: Date.parse("2026-12-18T10:15:00Z"),
    webhook: { url: ADDRESS, endpointId: endpointIdOf(ADDRESS), state: "pending", attempts: 0 },
  };
}

/** Webhooks that reach the test's receiver, with every change and log line recorded. */
function webhooks(options: Partial<WebhooksOptions> = {}) {
  const changes: JobWebhook[] = [];
  const lines: string[] = [];
  const log = createLog({ level: "debug", format: "json" }, { write: (text) => lines.push(text) });
  const sender = new Webhooks({
    keys,
    userAgent: "Reports",
    publicUrl: "https://reports.example.com",
    log,
    onChange: (_id, webhook) => changes.push(webhook),
    delaysMs: [0, 0, 0, 0],
    means: hooks.means(),
    ...options,
  });
  return { sender, changes, lines };
}

/**
 * How many requests of the jobs `pattern` matches the receiver got: a test counts only its own
 * jobs, as a request an earlier test's stop cut off may still arrive.
 */
const reached = (pattern: RegExp) =>
  hooks.received.filter(({ body }) =>
    pattern.test((JSON.parse(body) as { data: { id: string } }).data.id),
  ).length;

/** Verifies a received webhook as Standard Webhooks' v2a says, with the public key. */
function verified(received: Receiver["received"][number], endpointId: string): boolean {
  const { headers, body } = received;
  const digest = createHash("sha256")
    .update(
      `${endpointId}.${String(headers["webhook-id"])}.${String(headers["webhook-timestamp"])}.${body}`,
    )
    .digest();
  const raw = Buffer.from((keys[0]?.published ?? "").slice("whpk_".length), "base64");
  const publicKey = createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]),
    format: "der",
    type: "spki",
  });
  const signature = String(headers["webhook-signature"]).replace(/^v2a,/, "");
  return verify(null, digest, publicKey, Buffer.from(signature, "base64"));
}

test("delivers one signed message a receiver verifies with the public key and the endpoint ID", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 200 };
  const { sender, changes } = webhooks();
  sender.enqueue(job("succeeded"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  const [message] = hooks.received;
  assert.ok(message !== undefined);
  assert.deepEqual(JSON.parse(message.body), {
    type: "job.succeeded",
    timestamp: "2026-12-18T10:15:00.000Z",
    data: {
      id: "G7nqkK2v1wq0b8Qy4m3ZrA",
      state: "succeeded",
      status: "https://reports.example.com/v1/jobs/G7nqkK2v1wq0b8Qy4m3ZrA",
    },
  });
  assert.equal(message.headers["user-agent"], "Reports");
  assert.equal(message.headers["content-type"], "application/json");
  assert.match(String(message.headers["webhook-id"]), /^msg_[A-Za-z0-9_-]{22}$/);
  assert.ok(verified(message, endpointIdOf(ADDRESS)));
  // a message for another receiver does not verify here
  assert.ok(!verified(message, endpointIdOf("https://other.example.com/")));
  assert.deepEqual(changes, [{ ...job("succeeded").webhook, state: "delivered", attempts: 1 }]);
  await sender.close();
});

test("a job that printed with warnings sends them in data.warnings", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 200 };
  const { sender, changes } = webhooks();
  const warnings = [{ code: "pie-all-zero" as const, message: "m", hint: "h", path: "/report" }];
  sender.enqueue({ ...job("succeeded"), warnings });
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  const body = JSON.parse(hooks.received[0]?.body ?? "{}") as { data: { warnings?: unknown } };
  assert.deepEqual(body.data.warnings, warnings);
  await sender.close();
});

test("without server.publicUrl, the status address is the path alone", async () => {
  hooks.received.length = 0;
  const { sender, changes } = webhooks({ publicUrl: "" });
  sender.enqueue(job("failed"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  const body = JSON.parse(hooks.received[0]?.body ?? "{}") as { type: string; data: object };
  assert.equal(body.type, "job.failed");
  assert.deepEqual(body.data, {
    id: "G7nqkK2v1wq0b8Qy4m3ZrA",
    state: "failed",
    status: "/v1/jobs/G7nqkK2v1wq0b8Qy4m3ZrA",
  });
  await sender.close();
});

test("tries five times in all, with the same message id, then fails", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 503 };
  const { sender, changes } = webhooks();
  sender.enqueue(job("succeeded"));
  await waitFor("5 recorded webhook changes", () => changes.length === 5);
  assert.deepEqual(
    changes.map(({ state, attempts }) => `${state} ${String(attempts)}`),
    ["pending 1", "pending 2", "pending 3", "pending 4", "failed 5"],
  );
  assert.equal(changes[4]?.reason, "the receiver answered 503");
  assert.equal(new Set(hooks.received.map(({ headers }) => headers["webhook-id"])).size, 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(hooks.received.length, 5);
  await sender.close();
});

test("a final answer ends the delivery at once", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 410 };
  const { sender, changes } = webhooks();
  sender.enqueue(job("succeeded"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  assert.equal(changes[0]?.state, "failed");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(hooks.received.length, 1);
  await sender.close();
});

test("a cancelled job sends none, and its webhook shows skipped", async () => {
  hooks.received.length = 0;
  const { sender, changes } = webhooks();
  sender.enqueue(job("cancelled"));
  assert.deepEqual(changes, [{ ...job("cancelled").webhook, state: "skipped" }]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(hooks.received.length, 0);
  await sender.close();
});

test("the log names the webhook's host and nothing else of its address", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 500 };
  const { sender, changes, lines } = webhooks({ delaysMs: [] });
  sender.enqueue(job("succeeded"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  const line = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.equal(line.event, "webhook");
  assert.equal(line.host, "hooks.example.com");
  assert.equal(line.jobId, "G7nqkK2v1wq0b8Qy4m3ZrA");
  assert.equal(line.status, 500);
  assert.equal(line.state, "failed");
  assert.ok(!lines.join("").includes("s3cret") && !lines.join("").includes("/pdf"));
  await sender.close();
});

test("at most four attempts run at once; the rest wait", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 200, never: true };
  // attempts long enough that none ends while the test counts the first four
  const { sender, changes } = webhooks({
    delaysMs: [],
    means: { ...hooks.means(), totalMs: 1500 },
  });
  for (let index = 0; index < 6; index += 1)
    sender.enqueue(job("succeeded", `job${String(index)}`));
  await waitFor("at least 4 jobs' webhooks reached the receiver", () => reached(/^job[0-9]$/) >= 4);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(reached(/^job[0-9]$/), 4);
  // each of the first four times out after 1.5 s, and the two that waited follow
  await waitFor("6 recorded webhook changes", () => changes.length === 6);
  assert.equal(reached(/^job[0-9]$/), 6);
  await sender.close();
});

test("a stop drops the deliveries that wait for their next attempt", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 503 };
  // a next attempt far enough off that the stop surely comes first
  const { sender, changes } = webhooks({ delaysMs: [1000, 1000, 1000, 1000] });
  sender.enqueue(job("succeeded"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  await sender.close();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal(hooks.received.length, 1);
  // a job that finishes after the stop sends nothing
  sender.enqueue(job("succeeded"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(changes.length, 1);
  assert.equal(hooks.received.length, 1);
});

test("callers take turns: one whose receivers hang holds up no other caller", async () => {
  hooks.received.length = 0;
  hooks.answer = { status: 200, never: true };
  const { sender, changes } = webhooks({ delaysMs: [] });
  for (let index = 0; index < 6; index += 1) {
    sender.enqueue(job("succeeded", `slow${String(index)}`, "token:slow"));
  }
  sender.enqueue(job("succeeded", "quick", "token:quick"));
  await waitFor("at least 4 recorded webhook changes", () => changes.length >= 4);
  // when the first four end, the other caller's delivery goes before the slow caller's fifth
  await waitFor("at least 5 requests reached the receiver", () => hooks.received.length >= 5);
  const ids = hooks.received.map(
    ({ body }) => (JSON.parse(body) as { data: { id: string } }).data.id,
  );
  // two connections started together may arrive in either order; in turn order "quick" would be
  // seventh
  assert.ok(ids.slice(0, 5).includes("quick"), ids.join());
  await sender.close();
});

test("removing a job drops its delivery: one that waits for a slot, for its next attempt, or runs", async () => {
  // each drop comes at a moment the test makes sure of, never after a guessed time
  hooks.answer = { status: 200, never: true };
  const queued = webhooks({ delaysMs: [] });
  for (let index = 0; index < 5; index += 1)
    queued.sender.enqueue(job("succeeded", `removed${String(index)}`));
  // four run at once, so the fifth waits for a slot; dropped now, it never goes
  queued.sender.drop("removed4");
  await waitFor("4 recorded webhook changes", () => queued.changes.length === 4);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(reached(/^removed[0-9]$/), 4);
  await queued.sender.close();

  hooks.answer = { status: 503 };
  const changes: JobWebhook[] = [];
  const later = webhooks({
    delaysMs: [50, 50, 50, 50],
    // dropped right after its first attempt, before the next one's timer can fire
    onChange: (id, webhook) => {
      changes.push(webhook);
      setImmediate(() => {
        later.sender.drop(id);
      });
    },
  });
  later.sender.enqueue(job("succeeded", "later"));
  await waitFor("1 recorded webhook change", () => changes.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(reached(/^later$/), 1);
  await later.sender.close();

  hooks.answer = { status: 503, never: true };
  // an attempt that runs long enough for the test to drop it while it runs
  const running = webhooks({ delaysMs: [50], means: { ...hooks.means(), totalMs: 1000 } });
  running.sender.enqueue(job("succeeded", "running"));
  await waitFor("the running job's webhook reached the receiver", () => reached(/^running$/) === 1);
  running.sender.drop("running");
  // the attempt that ran times out, and no next one follows
  await new Promise((resolve) => setTimeout(resolve, 1300));
  assert.equal(reached(/^running$/), 1);
  assert.deepEqual(running.changes, []);
  await running.sender.close();
});
