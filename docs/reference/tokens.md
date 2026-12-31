---
title: Sign-in tokens
description: Signing callers in to the Pagestone REST server with static API tokens and OpenID Connect access tokens - scopes, making a token with token new, the auth.tokens entries, sending a token, the answers 401, 403 and 503, why a request got 401, expiry, rotation and removal, and issuers such as Authentik.
---

# Sign-in tokens

A token lets an application call the [REST server](rest-api.md). The operator makes it, gives it
to the application, and enters its hash in the [configuration](configuration.md). The application
sends it with every request.

An application can also send an access token of an identity provider such as Authentik, once the
operator names that provider in `auth.issuers` ([OpenID Connect](#openid-connect)).

Once the configuration sets `auth.tokens` or `auth.issuers`, the server signs callers in: every
route but the open ones needs a token, on loopback too. Without either, the server has no sign-in,
and it listens only on loopback unless `server.allowUnauthenticated` is `true`
([running without sign-in](rest-api.md#running-without-sign-in)).

## Scopes

A scope says what a token allows. A token without a scope reaches only the
[open routes](rest-api.md#routes), which need no token: a client or a webhook receiver reads them
before it has one. The one with a report is a [linked PDF](mcp.md#the-pdf), which the key in its
address protects.

| Scope | What it allows |
| --- | --- |
| `render` | `POST /v1/render`, `POST /v1/validate` and the [jobs](rest-api.md#jobs). A job belongs to the [owner](#the-entries) of the static token that created it, or to the issuer and subject of an access token: any other caller gets 404 for it |
| `reports:create` | [Upload a report](../concepts/uploaded-reports.md) under a new name, private or shared |
| `reports:change` | Change your own reports, share them, and go back to an old version |
| `reports:delete` | Delete your own reports, and bring them back |
| `reports:manage` | See, change, share, delete and bring back everyone's reports. Of another person's private report it shows only the name, the owner and whether it prints, and allows only to delete it and bring it back. It includes neither `render` nor `reports:create` |

Two names stand for several scopes, wherever a scope can stand:

| Set | Its scopes | For |
| --- | --- | --- |
| `user` | `render`, `reports:create`, `reports:change`, `reports:delete` | People who print and keep their own reports |
| `manager` | All five | People who look after everyone's reports |

A release never adds a scope to a set, so an update gives nobody new rights. The scopes for reports have an effect
only where the server [takes uploads](../concepts/uploaded-reports.md#switch-it-on), and
[who may do what](../concepts/uploaded-reports.md#who-may-do-what) shows them side by side.

## Making a token

```bash
pagestone token new --name reports --scope render --expires 2027-06-30
```

The command prints the token once, and the entry for the configuration, which holds only the
token's SHA-256. In the example below, the hash belongs to no published token, so an entry copied
from this page lets nobody in:

```text
The token, shown only now. Give it to the client and keep it secret:

  IqW8JLoE3uq08wD8YZfzckJGx-CQKCdncHIYfG06kHo

Add this entry to auth.tokens in the configuration file, then restart the server:

{
  "name": "reports",
  "sha256": "DEDR7MKg44n7UOthneZQnL11iUS3kB32dd1HncSAJlY",
  "scopes": [
    "render"
  ],
  "expires": "2027-06-30"
}
```

With `--json`, it writes `{ "token": ..., "entry": ... }` as one line instead, for a script that
puts the token into a secret store. The token goes to standard output, so do not run the command
where output is logged, such as in a CI job. It writes no file, reads no configuration and needs
no network. A token is 32 random bytes in base64url, 43
characters. Nobody can guess one, so a fast hash is safe to keep in the file. The server never
stores the token itself, so a lost token cannot be shown again: make a new one.

## The entries

`auth.tokens` is a list, set only in the configuration file: a list does not fit a variable, and
a `PAGESTONE_AUTH_` variable stops the start.

```json
{
  "auth": {
    "tokens": [
      {
        "name": "reports",
        "sha256": "DEDR7MKg44n7UOthneZQnL11iUS3kB32dd1HncSAJlY",
        "scopes": ["render"],
        "expires": "2027-06-30"
      }
    ]
  }
}
```

| Field | What it holds |
| --- | --- |
| `name` | The caller's name: unique, one printable line of at most 64 characters. |
| `owner` | Optional. The name that owns the token's reports and jobs, by the same rules. Without it, the token's `name`. Tokens with the same owner share their reports, jobs and limits per caller, so set it only for a token that [replaces another](#expiry-rotation-and-removal). |
| `sha256` | The SHA-256 of the token in base64url, as `token new` prints it. |
| `scopes` | The [scopes](#scopes) the token allows. `token new` needs at least one `--scope`; an entry written by hand may have none, and its token then gets 403 `insufficient-scope` on every route that needs one. |
| `expires` | Optional. The last day the token is valid, `YYYY-MM-DD`, in UTC. Without it, the token has no end. |

The start [checks](configuration.md#checked-before-the-start) the list and refuses a duplicate
name or hash, an unknown scope or field, and a hash that is not 32 bytes. A problem names an entry
by its place in the list, never by its hash. An empty list is sign-in without a token: every
route but the open ones answers 401. Leave `auth.tokens` out to go without sign-in.

## Sending a token

The token goes in the `Authorization` header, and only there:

```bash
curl --fail-with-body -H "Authorization: Bearer $PAGESTONE_TOKEN" \
  --json @request.json http://127.0.0.1:8080/v1/render --output report.pdf
```

A token in the address, as `?access_token=`, is refused on every route with 400
`request-syntax`, even on a server without sign-in: proxies log addresses, so such a token is no
longer secret. Make a new one.

The server hashes the token it receives and compares that hash with every entry in constant time,
so the answer takes as long whichever entry matches, or none.

## Answers

Errors are [Problem Details](rest-api.md#answers) with the `WWW-Authenticate` header of
[RFC 6750](https://www.rfc-editor.org/rfc/rfc6750), so OAuth clients understand them too.

| Case | Status | `code` | `WWW-Authenticate` |
| --- | --- | --- | --- |
| No token | 401 | `sign-in-required` | `Bearer` |
| An unknown or expired token, or another kind of `Authorization` | 401 | `sign-in-required` | `Bearer error="invalid_token"` |
| A valid token without the scope the route needs | 403 | `insufficient-scope`, with the scope in `scope` | `Bearer error="insufficient_scope", scope="render"`; for an issuer's token without `scope` |
| A token in the address | 400 | `request-syntax` | `Bearer error="invalid_request"` |
| An issuer's token while the server has not read that issuer's keys | 503 | `sign-in-unavailable`, with `Retry-After` | none |

With [issuers](#openid-connect), the header of every 401 and 403 also holds `resource_metadata`, the
address where an MCP client [finds the provider](mcp.md#signing-in-from-an-mcp-client). A client asks
the provider for the scope a 403 names in this header. The provider does not know Pagestone's scopes,
so for its tokens only the body names the missing one.

A token in the address is refused first, on every route. Then a path that does not exist answers
404 and a wrong method 405, with or without a token; 401 and 403 come only on a route that exists
and takes the method. An expired token gets the same answer as an unknown one, so the answer does
not tell whether a guessed token once existed. Neither the answer nor the server's log ever holds
the token or its hash. The line of a signed-in request names a static token's `name` in its field
`token`, or an access token's `issuer` and `subject` ([operations and logs](operations.md)).

### Why a request got 401 { #auth-reason }

The line of a 401 says why in `authReason`, so you can find a wrong setting without the caller
learning which check failed. The line of an expired static token also names it in `token`.
`issuer` names the configured issuer the access token was checked against; a token that names no
configured issuer has none.

| `authReason` | What happened | What to check |
| --- | --- | --- |
| `no_token` | No `Authorization` header | Whether a proxy in front drops the header |
| `malformed` | An `Authorization` that is no Bearer token, or an access token that does not parse | How the client sends the token |
| `unknown_token` | A static token that no entry has. Without issuers, every token is read as a static one, and with them every token that is no JWT ([OpenID Connect](#openid-connect)) | The entry's `sha256`, made with `token new`; or `auth.issuers`, and whether the provider issues JWT access tokens |
| `expired` | A static token after its `expires` day, or an access token after its `exp` | A static token: renew its entry ([expiry](#expiry-rotation-and-removal)). An access token: the client's token refresh, and the clocks of the server and the provider |
| `unknown_issuer` | An access token whose `iss` is no configured issuer | The `issuer` setting, to the last character, such as a trailing `/` |
| `audience` | Its `aud` names neither the issuer's `audience` nor the server's resource | The `audience` setting, and the audience the provider puts in the token |
| `not_yet_valid` | Its `nbf` is more than 60 seconds ahead | The clocks of the server and the provider |
| `claims` | Its `exp` or `sub` is missing, empty or of the wrong type, or another claim is malformed | Whether the provider puts both in the token |
| `algorithm` | It is signed with an algorithm outside RS256, PS256, ES256 and EdDSA, such as HMAC | The provider's signing key: Authentik needs one, or it signs with HMAC ([OpenID Connect](#openid-connect)) |
| `unknown_key` | No key of the issuer fits its `kid` and algorithm, or several do, or the keys could not be read again | [The issuer's keys](#the-issuers-keys), and an `issuer_unavailable` line |
| `signature` | Its signature does not match the issuer's key | Whether the token comes from that issuer |
| `invalid` | Any other failure of the check, such as a key the server cannot use | The token, decoded with a JWT tool on your own machine, and the issuer's key set |

## Expiry, rotation and removal

The server reads `auth.tokens` when it starts. A change takes effect with the next start. A stop
lets the requests it has finish and cancels its jobs
([starting the server](rest-api.md#starting-the-server)).

- **Expiry.** A token is valid through its last day, in UTC, and gets 401 from the next day on. At
  the start, the server logs a `token_expired` line at `warn` for each expired entry, with its name,
  and starts. Remove or renew the entry.
- **Rotation without a gap.** Make a new token with the same scopes, under a new name and with the
  owner of the old one: the old entry's `owner`, or its name when it has none. For the token
  `reports`, that is `token new --name reports-2027 --owner reports`, and a year later
  `--name reports-2028 --owner reports`. Add the entry and restart. Give the new token to the
  application, then remove the old entry and restart again. With another owner or none, the new
  token does not reach the private reports of the old one. Correct `owner` and restart, and it does.
- **Replacement at once.** Put the new hash into the old entry and restart. The old token gets
  401 from then on, even where the application has not switched yet.
- **Removal.** Remove the entry and restart. The token gets 401 from then on. Do not
  use its name, or its `owner`, for another application later: that one would own what the old one
  made.

## OpenID Connect

The server also takes the access tokens of OpenID Connect issuers, such as an application in
Authentik. Access is given with groups at the provider, and the configuration decides which group
gets which scope. A token with three dot-separated parts is read as such a token, any other as a
static one; static tokens and issuers may be set together.

```json
{
  "auth": {
    "issuers": [
      {
        "issuer": "https://auth.example.org/application/o/pagestone/",
        "audience": "pagestone",
        "scopes": { "claim": "groups", "map": { "report-writers": ["render"] } }
      }
    ]
  }
}
```

| Field | What it holds |
| --- | --- |
| `issuer` | The issuer as its tokens name it in `iss`, matched exactly, a trailing slash included. Unique; `https`, or plain `http` for a [test issuer](#a-test-issuer). |
| `audience` | A value the token's `aud` must hold, such as the client ID of the application, or a list of up to 10 values of which it must hold one. Any token of the issuer with such a value signs in, an ID token too: keep the application to Pagestone. Optional with `server.publicUrl`: a token for the server's [MCP resource](mcp.md#signing-in-from-an-mcp-client) signs in too. |
| `scopes.claim` | The claim whose values give the scopes, such as `groups`. A text is read as words separated by spaces, a list as its texts. |
| `scopes.map` | Each value of the claim with the [scopes](#scopes) it gives. A value it does not list gives none, and a token without a scope reaches only the open routes. |

`auth.issuers` holds at most 10 issuers, set only in the configuration file. Authentik gives each
application an issuer of its own, so each application is an entry. Give its provider a signing
key: without one, Authentik signs with HMAC, which the server refuses. Its scope `profile` puts
`groups` into the token. The caller of an access token is its issuer and its subject (`sub`): its
jobs belong to them.

A program without a person, such as a nightly job, signs in with the client credentials grant.
Authentik makes a service account for it, named after the provider,
`ak-<provider name>-client_credentials`: put that account into the group the map names, then ask
for the token with the scopes that carry the claim, `openid profile` for `groups` in Authentik:

```bash
token=$(curl --fail-with-body --silent --show-error https://auth.example.org/application/o/token/ \
  --data grant_type=client_credentials --data client_id=pagestone \
  --data-urlencode client_secret="$CLIENT_SECRET" --data-urlencode "scope=openid profile" \
  | jq --raw-output .access_token)
curl --fail-with-body --json @invoice.json --header "Authorization: Bearer $token" \
  https://pagestone.example.org/v1/render --output invoice.pdf
```

In Authentik, a token without `profile` has no `groups`, so it reaches only the open routes and
gets 403 `insufficient-scope`. Another provider names the grant's account and the scope that
carries the claim differently; the token's claims show what the server reads.

The server checks every token with the keys of the issuer it names, and only with that issuer's
audience and mapping:

- the signature, with a key of the issuer that matches the token's `kid`
- the algorithm: `RS256`, `PS256`, `ES256` or `EdDSA`; `none` and the HMAC algorithms are refused,
  and a key that names an `alg` checks only tokens of that `alg`
- `iss`, `aud` (the `audience`, or the MCP resource with `server.publicUrl`), `exp` and `nbf`,
  with 60 seconds of allowed clock difference; a token needs `exp` and `sub`

There is no revocation list: a token works until it expires. Give access tokens a short lifetime
at the provider, such as 10 minutes.

### The issuer's keys

Once the server listens, it reads each issuer's `/.well-known/openid-configuration` and the key
set its `jwks_uri` names ([network requests](../network-requests.md)). Each answer may take at
most 10 seconds and 256 KiB, follows no redirect, and a key set may hold at most 20 signing keys.
The server reads the keys again every hour. A token with a `kid` it does not know makes it read them again at once, at most once a minute
per issuer. So a token signed with a new key within that minute gets 401, and the next one after
it signs in.

Each issuer loads on its own. While an issuer's keys have not been read, its tokens get 503
`sign-in-unavailable` with `Retry-After`, and the server tries again every 30 seconds; the tokens
of the other issuers and the static tokens work. A failed read is an `issuer_unavailable` line at
`warn`. Without a static token, `/readyz` answers ready only once at least one issuer's keys are
read. Its `issuersNotLoaded` counts the issuers not loaded without naming them
([REST API](rest-api.md#routes)). A provider that is down later leaves the keys read before in
use, even a key it has withdrawn since, until a read succeeds. A key set without a signing key
counts as a failed read.

### A test issuer

An issuer address must use `https`. For a test issuer on the same machine, set
`auth.allowInsecureIssuers` to `true`: it allows plain `http` to a loopback address, and nothing
more. Never set it on a server others use.
