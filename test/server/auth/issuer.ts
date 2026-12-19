// A local OpenID Connect issuer on loopback, over plain http, for the tests of sign-in with an
// issuer's tokens: it serves its metadata and key set, signs tokens with its own keys, rotates
// them, and counts the requests it answered. No test reaches the network.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";

/** One signing key of the issuer. */
export interface IssuerKey {
  readonly kid: string;
  readonly alg: string;
  readonly privateKey: CryptoKey;
  readonly jwk: JWK;
}

export interface LocalIssuer {
  /** The issuer as tokens name it, with a trailing slash as Authentik writes it. */
  readonly issuer: string;
  /** The keys its key set serves; a test replaces them to rotate. */
  keys: IssuerKey[];
  /** The requests it answered, by path. */
  readonly requests: string[];
  /** What the metadata says, before the test changes it. */
  metadata: Record<string, unknown>;
  /** Signs `claims` with `key` (default: the first key), with the issuer, audience and times filled in. */
  sign(
    claims?: Readonly<Record<string, unknown>>,
    key?: IssuerKey,
    header?: Record<string, unknown>,
  ): Promise<string>;
  close(): Promise<void>;
}

let next = 0;

/** A new signing key of `alg`, with a `kid` of its own. */
export async function issuerKey(alg = "ES256"): Promise<IssuerKey> {
  const { privateKey, publicKey } = await generateKeyPair(alg, { extractable: true });
  next += 1;
  const kid = `key-${String(next)}`;
  return { kid, alg, privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg, use: "sig" } };
}

/** Starts an issuer with one ES256 key, whose path names it, such as `/application/o/one/`. */
export async function startIssuer(name = "one"): Promise<LocalIssuer> {
  const server: Server = createServer((request, response) => {
    const path = request.url ?? "";
    local.requests.push(path);
    const body =
      path === `/application/o/${name}/.well-known/openid-configuration`
        ? local.metadata
        : path === `/application/o/${name}/jwks/`
          ? { keys: local.keys.map((key) => key.jwk) }
          : undefined;
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" });
    response.end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const issuer = `http://127.0.0.1:${String(port)}/application/o/${name}/`;
  const local: LocalIssuer = {
    issuer,
    keys: [await issuerKey()],
    requests: [],
    metadata: { issuer, jwks_uri: `${issuer}jwks/` },
    async sign(claims = {}, key = local.keys[0], header = {}) {
      if (key === undefined) throw new Error("the issuer has no key");
      const seconds = Math.floor(Date.now() / 1000);
      return new SignJWT({
        iss: issuer,
        aud: "pagestone",
        sub: "user-1",
        iat: seconds,
        exp: seconds + 300,
        ...claims,
      })
        .setProtectedHeader({ alg: key.alg, kid: key.kid, ...header })
        .sign(key.privateKey);
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
  return local;
}
