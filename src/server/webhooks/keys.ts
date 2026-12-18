// The signature of a webhook (#36): Standard Webhooks' asymmetric scheme `v2a`, Ed25519 over the
// SHA-256 of `endpoint_id.msg_id.timestamp.body`. The official receiver libraries for JavaScript,
// Python, Go and C# verify it with the public key and the endpoint ID
// (docs/reference/webhooks.md#verifying-a-webhook). The keys are PEM files the operator makes.
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

/** A signing key as read from its file. */
export interface SigningKey {
  readonly privateKey: KeyObject;
  /** The public key as Standard Webhooks shows it to receivers: `whpk_` and its base64. */
  readonly published: string;
}

/** A key file that cannot be used, named by its place in webhooks.keyFiles, never its content. */
export class KeyFileError extends Error {
  constructor(index: number, reason: string) {
    super(`webhooks.keyFiles, entry ${String(index + 1)}: ${reason}`);
    this.name = "KeyFileError";
  }
}

/** The most bytes a key file may have: a PEM Ed25519 key has about 120. */
const KEY_FILE_BYTES = 16 * 1024;

/** The raw 32 bytes of an Ed25519 public key: the last bytes of its SubjectPublicKeyInfo. */
const RAW_PUBLIC_KEY_BYTES = 32;

/** The key in one PEM file: an Ed25519 private key, as `openssl genpkey -algorithm ed25519` writes it. */
async function readKey(path: string, index: number): Promise<SigningKey> {
  let text: Buffer;
  try {
    // a regular file of a key's size only: a device or a pipe would never end
    const file = await stat(path);
    if (!file.isFile() || file.size > KEY_FILE_BYTES) {
      throw new KeyFileError(index, "the file is no key file of at most 16 KiB.");
    }
    text = await readFile(path);
  } catch (error) {
    if (error instanceof KeyFileError) throw error;
    const code = (error as NodeJS.ErrnoException).code ?? "an error";
    throw new KeyFileError(index, `the file cannot be read: ${code}.`);
  }
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(text);
  } catch {
    throw new KeyFileError(index, "the file holds no private key in PEM.");
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new KeyFileError(index, "the key is no Ed25519 key.");
  }
  const spki = createPublicKey(privateKey).export({ type: "spki", format: "der" });
  const raw = spki.subarray(spki.byteLength - RAW_PUBLIC_KEY_BYTES);
  return { privateKey, published: `whpk_${raw.toString("base64")}` };
}

/** The keys of webhooks.keyFiles, in their order, or a KeyFileError for the first that fails. */
export function readKeys(paths: readonly string[]): Promise<SigningKey[]> {
  return Promise.all(paths.map((path, index) => readKey(path, index)));
}

/**
 * The endpoint ID of a webhook address: `ep_` and the SHA-256 of the address in base64url. The
 * scheme forbids a dot in it, which every address has; this one is bound to the address, so a
 * message for one receiver does not verify at another, and nobody can choose it.
 */
export function endpointIdOf(url: string): string {
  return `ep_${createHash("sha256").update(url).digest("base64url")}`;
}

/** What one signature covers. `timestamp` is in whole seconds since the epoch. */
export interface Signed {
  readonly endpointId: string;
  readonly messageId: string;
  readonly timestamp: number;
  readonly body: string;
}

/**
 * The `webhook-signature` header for `signed`: one `v2a` signature per key, separated by spaces,
 * so a receiver keeps verifying while it moves from an old key to a new one.
 */
export function signatureOf(keys: readonly SigningKey[], signed: Signed): string {
  const { endpointId, messageId, timestamp, body } = signed;
  const digest = createHash("sha256")
    .update(`${endpointId}.${messageId}.${String(timestamp)}.${body}`)
    .digest();
  return keys
    .map(({ privateKey }) => `v2a,${sign(null, digest, privateKey).toString("base64")}`)
    .join(" ");
}
