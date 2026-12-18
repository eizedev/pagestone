// The requests the server makes to an OpenID Connect issuer (#35, docs/network-requests.md): its
// metadata at <issuer>/.well-known/openid-configuration, then the key set its jwks_uri names, and
// no other address. Each answer is capped in size and time and follows no redirect. An address must
// use https; plain http only to a loopback address, and only when the operator allows it for tests.
import type { JSONWebKeySet } from "jose";

/** The most bytes of an answer, and the longest wait for one. */
const ISSUER_FETCH = Object.freeze({ bytes: 262_144, timeoutMs: 10_000 });

/** The most signing keys an issuer's key set may hold: each is kept while the server runs. */
const MAX_KEYS = 20;

/** Why an issuer could not be read, in words for the log: never the answer's content. */
class IssuerReadError extends Error {
  override readonly name = "IssuerReadError";
}

/** The host names of a loopback address, as the URL parser writes them. */
const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** Why the server may not request `address`, or undefined when it may. */
export function addressProblem(address: string, insecureLoopback: boolean): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "is not an absolute address";
  }
  if (url.username !== "" || url.password !== "") return "holds a user name or password";
  if (url.protocol === "https:") return undefined;
  if (url.protocol === "http:" && insecureLoopback && LOOPBACK.has(url.hostname)) return undefined;
  return insecureLoopback
    ? "uses neither https nor plain http to a loopback address"
    : "does not use https";
}

/** `address` for a log line: a user name and password the issuer's metadata named stay out. */
function withoutCredentials(address: string): string {
  const url = URL.parse(address);
  if (url === null) return "An address";
  url.username = "";
  url.password = "";
  return url.href;
}

/** The address of an issuer's metadata: OpenID Connect Discovery appends to the issuer as written. */
const metadataAddress = (issuer: string) =>
  `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;

/** The body of `response`, refused once it passes ISSUER_FETCH.bytes. */
async function cappedText(response: Response, address: string): Promise<string> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > ISSUER_FETCH.bytes) {
      throw new IssuerReadError(
        `${address} answered with more than ${String(ISSUER_FETCH.bytes)} bytes`,
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The JSON object at `address`, or an IssuerReadError that says why not. */
async function readObject(address: string, insecureLoopback: boolean): Promise<object> {
  const shown = withoutCredentials(address);
  const problem = addressProblem(address, insecureLoopback);
  if (problem !== undefined) throw new IssuerReadError(`${shown} ${problem}`);
  let response: Response;
  try {
    response = await fetch(address, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(ISSUER_FETCH.timeoutMs),
    });
  } catch (error) {
    throw new IssuerReadError(`${shown} could not be reached`, { cause: error });
  }
  if (!response.ok) throw new IssuerReadError(`${shown} answered ${String(response.status)}`);
  let value: unknown;
  try {
    value = JSON.parse(await cappedText(response, shown));
  } catch (error) {
    if (error instanceof IssuerReadError) throw error;
    throw new IssuerReadError(`${shown} did not answer with JSON`, { cause: error });
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new IssuerReadError(`${shown} did not answer with a JSON object`);
  }
  return value;
}

/** The signing keys of a key set: those without `use`, or with `use` "sig". */
function signingKeys(set: object, shown: string): JSONWebKeySet {
  const keys = "keys" in set ? set.keys : undefined;
  if (!Array.isArray(keys)) throw new IssuerReadError(`${shown} holds no list of keys`);
  const signing = keys.filter(
    (key: unknown): key is JSONWebKeySet["keys"][number] =>
      typeof key === "object" && key !== null && (!("use" in key) || key.use === "sig"),
  );
  // an empty set would refuse every token until the next read: keep the keys read before instead
  if (signing.length === 0) throw new IssuerReadError(`${shown} holds no signing keys`);
  if (signing.length > MAX_KEYS) {
    throw new IssuerReadError(`${shown} holds more than ${String(MAX_KEYS)} signing keys`);
  }
  return { keys: signing };
}

/**
 * Reads the signing keys of `issuer`: its metadata, which must name the issuer exactly as
 * configured, then the key set at its jwks_uri. Throws an IssuerReadError that says what failed.
 */
export async function readIssuerKeys(
  issuer: string,
  insecureLoopback: boolean,
): Promise<JSONWebKeySet> {
  const address = metadataAddress(issuer);
  const metadata = await readObject(address, insecureLoopback);
  if (!("issuer" in metadata) || metadata.issuer !== issuer) {
    throw new IssuerReadError(`${address} names another issuer`);
  }
  if (!("jwks_uri" in metadata) || typeof metadata.jwks_uri !== "string") {
    throw new IssuerReadError(`${address} names no jwks_uri`);
  }
  const keySet = await readObject(metadata.jwks_uri, insecureLoopback);
  return signingKeys(keySet, withoutCredentials(metadata.jwks_uri));
}
