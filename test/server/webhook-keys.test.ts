import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  endpointIdOf,
  KeyFileError,
  readKeys,
  signatureOf,
} from "../../src/server/webhooks/keys.ts";

const dir = mkdtempSync(join(tmpdir(), "pagestone-webhook-keys-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes `text` to a file in the test's folder and returns its path. */
function file(name: string, text: string | Buffer): string {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

/** The PEM file of an Ed25519 private key from its 32-byte seed, as openssl writes one. */
function pemOfSeed(seed: Buffer): string {
  // the DER of a PKCS#8 Ed25519 key is this prefix and the seed (RFC 8410)
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const base64 = der.toString("base64");
  return `-----BEGIN PRIVATE KEY-----\n${base64}\n-----END PRIVATE KEY-----\n`;
}

/** A new Ed25519 key's PEM file. */
const newKey = (name: string) =>
  file(name, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));

test("signs the example of Standard Webhooks' spec as the spec does", async () => {
  // the example key and message of the spec's section on asymmetric signatures
  const seed = Buffer.from("4uKPjji/dhB8w6GW3YYDnIMYvXcdHrvH6lidTr4Z+EY=", "base64");
  const keys = await readKeys([file("spec.pem", pemOfSeed(seed))]);
  assert.equal(keys[0]?.published, "whpk_uWKK13PfwqyOgrqT0OrWKcS2uVD7e89+oUKnkoPjx7w=");
  const signature = signatureOf(keys, {
    endpointId: "ep_2fVZdC8Kx9TR4ZoCqHWt3NnLgRb",
    messageId: "msg_2KWPBgLlAfxdpx2AI54pPJ85f4W",
    timestamp: 1674087231,
    body: '{"type":"contact.created","timestamp":"2022-11-03T20:26:10.344522Z","data":{"id":"1f81eb52-5198-4599-803e-771906343485"}}',
  });
  assert.equal(
    signature,
    "v2a,kG9XaxZjAEpKB8KeQQb5G1Xp73YH5Rf5gxoWe7cg1kYMiyspdtZXe9w+dAwKeOurAwxfqmlOG/QR4m9s37DzAg==",
  );
});

test("every key signs, the first first, so a receiver can move to a new key", async () => {
  const keys = await readKeys([newKey("new.pem"), newKey("old.pem")]);
  const signed = { endpointId: "ep_x", messageId: "msg_y", timestamp: 1, body: "{}" };
  const parts = signatureOf(keys, signed).split(" ");
  assert.equal(parts.length, 2);
  const digest = createHash("sha256").update("ep_x.msg_y.1.{}").digest();
  parts.forEach((part, index) => {
    assert.ok(part.startsWith("v2a,"));
    const signature = Buffer.from(part.slice(4), "base64");
    const key = keys[index];
    assert.ok(key !== undefined && verify(null, digest, key.privateKey, signature));
  });
});

test("an endpoint ID is bound to its address and holds no dot, which the scheme forbids", () => {
  const id = endpointIdOf("https://hooks.example.com/pdf?x=1");
  assert.match(id, /^ep_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(id, endpointIdOf("https://hooks.example.com/pdf?x=2"));
  assert.equal(id, endpointIdOf("https://hooks.example.com/pdf?x=1"));
});

test("refuses a key file it cannot use, named by its place, never by its content", async () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
    type: "pkcs8",
    format: "pem",
  }) as string;
  const cases: [string, string][] = [
    [join(dir, "missing.pem"), "webhooks.keyFiles, entry 2: the file cannot be read: ENOENT."],
    [
      file("text.pem", "not a key"),
      "webhooks.keyFiles, entry 2: the file holds no private key in PEM.",
    ],
    [file("rsa.pem", rsa), "webhooks.keyFiles, entry 2: the key is no Ed25519 key."],
  ];
  for (const [path, message] of cases) {
    await assert.rejects(readKeys([newKey("good.pem"), path]), (error: unknown) => {
      assert.ok(error instanceof KeyFileError);
      assert.equal(error.message, message);
      return true;
    });
  }
});
