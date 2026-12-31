// Sign-in of the REST server (docs/reference/tokens.md): static API tokens (#34) and the access
// tokens of OpenID Connect issuers (#35, issuers.ts). Once the configuration sets auth.tokens or
// auth.issuers, every route that names a scope needs a token with that scope, on loopback too; the
// open routes (the health routes, the OpenAPI document and the schemas) need none. A token with
// three dot-separated parts is read as an issuer's JWT when issuers are set, any other as a static
// one. Without sign-in, start.ts allows only loopback, unless the operator set
// server.allowUnauthenticated. An answer never names the token or its hash.
import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  hashBytes,
  isExpired,
  scopesOf,
  tokenHash,
  type Scope,
  type Settings,
  type TokenEntry,
} from "../../engine/index.ts";
import type { Log } from "../log.ts";
import { HttpProblem } from "../problem.ts";
import type { ReadyState } from "../readiness.ts";
import type { Said } from "../requests.ts";
import { addressProblem } from "./discovery.ts";
import { isJwt, issuersOf, type Issuers } from "./issuers.ts";
import type { AuthReason } from "./refusal.ts";

/** One configured token, ready to compare: its entry, the bytes of its hash and its scopes. */
interface Key {
  readonly entry: TokenEntry;
  readonly hash: Buffer;
  readonly scopes: ReadonlySet<Scope>;
}

/** The server's sign-in: every configured static token, and the issuers when set. */
export interface SignIn {
  readonly keys: readonly Key[];
  readonly issuers: Issuers | undefined;
}

/**
 * The sign-in of the configured `auth` settings, undefined when neither tokens nor issuers are set
 * (no sign-in), or why the server does not start: an issuer address it does not request, or an
 * issuer without an audience on a server without `resource`, the MCP resource of server.publicUrl.
 */
export function signInOf(
  { tokens, issuers, allowInsecureIssuers }: Settings["auth"],
  log: Pick<Log, "write">,
  resource?: string,
): SignIn | undefined | { readonly problem: string } {
  for (const { issuer, audience } of issuers ?? []) {
    const problem = addressProblem(issuer, allowInsecureIssuers);
    if (problem !== undefined) {
      return {
        problem: `the issuer ${issuer} ${problem}; see auth.allowInsecureIssuers for a test issuer.`,
      };
    }
    if (audience === undefined && resource === undefined) {
      return {
        problem: `the issuer ${issuer} has no audience; set its audience, or server.publicUrl, so that tokens for the server's resource sign in.`,
      };
    }
  }
  if (tokens === null && issuers === null) return undefined;
  return {
    issuers:
      issuers === null
        ? undefined
        : issuersOf(issuers, { insecureLoopback: allowInsecureIssuers, resource, log }),
    keys: (tokens ?? []).map((entry) => {
      const hash = hashBytes(entry.sha256);
      // the check of the settings lets only a hash of 32 bytes through
      if (hash === undefined) throw new RangeError(`the token ${entry.name} has no checked hash`);
      return { entry, hash, scopes: scopesOf(entry.scopes) };
    }),
  };
}

/** The owner of every job on a server without sign-in: the job id is the secret. */
const ANYONE = "anyone";

/**
 * The owner of a request's jobs: the owner of the static token it signed in with, which is its name
 * unless its entry says otherwise, the issuer and subject of an issuer's token, or without sign-in
 * ANYONE. The prefixes keep the three apart.
 */
export function ownerOf({ caller, owner = caller, issuer, subject }: Said): string {
  if (owner !== undefined) return `token:${owner}`;
  if (issuer !== undefined && subject !== undefined) {
    return `oidc:${JSON.stringify([issuer, subject])}`;
  }
  return ANYONE;
}

/** Who takes a turn in the wait list: the owner when signed in, else the caller's `address`. */
export function callerOf(address: string | undefined, said: Said): string {
  const owner = ownerOf(said);
  return owner === ANYONE ? (address ?? ANYONE) : owner;
}

/** How callers sign in, as the `started` line names it: by static tokens, an issuer's, both, or not. */
export function authOf({ tokens, issuers }: Pick<Settings["auth"], "tokens" | "issuers">): string {
  const ways = [tokens === null ? [] : ["tokens"], issuers === null ? [] : ["oidc"]].flat();
  return ways.length === 0 ? "none" : ways.join("+");
}

/** What readiness needs of the sign-in: its issuers, and whether a static token signs in. */
export function readyOf(signIn: SignIn | undefined): Pick<ReadyState, "issuers" | "staticTokens"> {
  return { issuers: signIn?.issuers, staticTokens: (signIn?.keys.length ?? 0) > 0 };
}

/** The entries whose token has expired at `now`, for the start's warnings. */
export function expiredTokens(signIn: SignIn | undefined, now: Date): TokenEntry[] {
  return (signIn?.keys ?? []).map(({ entry }) => entry).filter((entry) => isExpired(entry, now));
}

/** A bearer token as RFC 6750 writes it (b64token), after the scheme. */
const BEARER = /^Bearer +([A-Za-z0-9._~+/-]+=*) *$/i;

/** A Bearer challenge with `fields`, and resource_metadata where the server has its metadata. */
function challenge(fields: string[], metadata: string | undefined): string {
  const all = [...fields, ...(metadata === undefined ? [] : [`resource_metadata="${metadata}"`])];
  return all.length === 0 ? "Bearer" : `Bearer ${all.join(", ")}`;
}

/**
 * The problem of a request without a known, valid token. `reason` goes into `said` for the log line
 * only: the answer is the same for every token it refuses.
 */
function unauthenticated(said: Said, reason: AuthReason, metadata?: string): HttpProblem {
  said.authReason = reason;
  const sent = reason !== "no_token";
  return new HttpProblem(
    {
      code: "sign-in-required",
      detail: sent
        ? "The token is not known, or it has expired."
        : "The route needs a token: send it as Authorization: Bearer <token>.",
    },
    { "www-authenticate": challenge(sent ? ['error="invalid_token"'] : [], metadata) },
  );
}

/** The bearer token `message` sends, or a 401. */
function bearerOf(message: IncomingMessage, said: Said, metadata: string | undefined): string {
  const header = message.headers.authorization;
  if (header === undefined) throw unauthenticated(said, "no_token", metadata);
  const token = BEARER.exec(header)?.[1];
  if (token === undefined) throw unauthenticated(said, "malformed", metadata);
  return token;
}

/**
 * The configured static token `token` is, or a 401. Its hash is compared with every configured
 * hash in constant time, the loop never ends early, so the answer takes as long whichever entry
 * matches, or none. An expired token gets the same answer as an unknown one, so the answer does
 * not tell whether a guessed token once existed; only its log line names it.
 */
function keyOf(token: string, signIn: SignIn, said: Said, metadata: string | undefined): Key {
  const hash = tokenHash(token);
  let found: Key | undefined;
  for (const key of signIn.keys) {
    const equal = timingSafeEqual(hash, key.hash);
    if (equal && found === undefined) found = key;
  }
  if (found === undefined) throw unauthenticated(said, "unknown_token", metadata);
  if (isExpired(found.entry, new Date())) {
    // its name, for the operator to renew it: the caller holds the token itself
    said.caller = found.entry.name;
    throw unauthenticated(said, "expired", metadata);
  }
  return found;
}

/**
 * The scopes of an issuer's access token, with its issuer and subject in `said`; 401 for a token
 * no issuer signs in, 503 while its issuer's keys have not been read, both with the issuer alone
 * where the token names a configured one.
 */
async function issuerScopes(
  token: string,
  issuers: Issuers,
  said: Said,
  metadata: string | undefined,
): Promise<ReadonlySet<Scope>> {
  const verdict = await issuers.verify(token);
  // the configured issuer, for the operator to find the setting; nothing else of a refused token
  said.issuer = verdict.issuer;
  if (verdict.kind === "refused") throw unauthenticated(said, verdict.reason, metadata);
  if (verdict.kind === "not-loaded") {
    throw new HttpProblem(
      {
        code: "sign-in-unavailable",
        detail: "The keys of the token's issuer have not been read yet; try again later.",
      },
      { "retry-after": String(verdict.retryAfterSec) },
    );
  }
  said.subject = verdict.subject;
  said.username = verdict.username;
  return verdict.scopes;
}

/** The scope or scopes of a route; of several, any one opens it. */
export type Needed = Scope | readonly [Scope, ...Scope[]];

/**
 * Lets `message` through to a route that needs `needed`, or throws its problem: 401 without a
 * known, valid token, 403 with one that lacks the scope, 503 while the keys of its issuer have not
 * been read. Who signed in goes into `said` for the request's log line and the owner of its jobs,
 * with what their token allows, a 403's too: a static token's name, or an issuer's token's issuer and subject. Without sign-in,
 * every caller is let through. `metadata`, the address of the resource's metadata (RFC 9728) on a
 * server with issuers, goes into the challenges of 401 and 403. The challenge names the missing scope
 * only to a static token: a client asks its issuer for the scope it finds there, and an issuer does
 * not know the server's scopes. The body names it to both.
 */
export async function authorize(
  message: IncomingMessage,
  signIn: SignIn | undefined,
  needed: Needed,
  said: Said,
  metadata?: string,
): Promise<void> {
  if (signIn === undefined) return;
  const token = bearerOf(message, said, metadata);
  let scopes: ReadonlySet<Scope>;
  const issued = signIn.issuers !== undefined && isJwt(token);
  if (issued) {
    scopes = await issuerScopes(token, signIn.issuers, said, metadata);
  } else {
    const key = keyOf(token, signIn, said, metadata);
    said.caller = key.entry.name;
    said.owner = key.entry.owner;
    scopes = key.scopes;
  }
  said.scopes = scopes;
  const all: readonly Scope[] = typeof needed === "string" ? [needed] : needed;
  if (all.some((scope) => scopes.has(scope))) return;
  // the first is the one most callers of the route have
  const [scope] = all as [Scope];
  const fields = ['error="insufficient_scope"', ...(issued ? [] : [`scope="${scope}"`])];
  throw new HttpProblem(
    {
      code: "insufficient-scope",
      detail: `The token does not have the scope ${scope}, which the route needs.`,
      scope,
    },
    { "www-authenticate": challenge(fields, metadata) },
  );
}

/**
 * Refuses a token in the address, as RFC 6750's `access_token` parameter: proxies log addresses,
 * so a token there is no longer secret. It is refused on every route, with or without sign-in,
 * so the caller learns it at once.
 */
export function refuseTokenInQuery(url: URL): void {
  if (!url.searchParams.has("access_token")) return;
  throw new HttpProblem(
    {
      code: "request-syntax",
      detail: "A token goes in the Authorization header, never in the address.",
    },
    { "www-authenticate": 'Bearer error="invalid_request"' },
  );
}
