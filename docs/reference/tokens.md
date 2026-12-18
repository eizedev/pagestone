---
title: Tokens
description: Signing callers in to the Pagestone REST server with static API tokens - scopes, making a token with token new, the auth.tokens entries, sending a token, the answers 401 and 403, expiry, rotation and removal.
---

# Tokens

A token lets an application call the [REST server](rest-api.md). The operator makes it, gives it
to the application, and enters its hash in the [configuration](configuration.md). The application
sends it with every request.

Once the configuration sets `auth.tokens`, the server signs callers in: every route but the open
ones needs a token, on loopback too. Without `auth.tokens`, the server has no sign-in, and it
listens only on loopback unless `server.allowUnauthenticated` is `true`
([where it listens](rest-api.md#where-it-listens)).

## Scopes

A scope says what a token allows. A token without a scope reaches only the open routes.

| Scope | What it allows |
| --- | --- |
| `render` | `POST /v1/render`, `POST /v1/validate` and the [jobs](rest-api.md#jobs). A job belongs to the token that created it: any other token gets 404 for it |

The open routes need no token: `GET /healthz`, `GET /readyz`, `GET /v1/openapi.json`, the
[JSON Schemas](rest-api.md#the-schemas) under `/v1/schemas/` and the
[webhooks' public keys](webhooks.md#verifying-a-webhook) at `/v1/webhook-keys`. They hold no
customer data, and a client or a webhook receiver reads them before it has a token.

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
| `sha256` | The SHA-256 of the token in base64url, as `token new` prints it. |
| `scopes` | The [scopes](#scopes) the token allows; may be empty. |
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
`request-syntax`, also on a server without sign-in: proxies log addresses, so such a token is no
longer secret. Make a new one.

The server hashes the token it receives and compares that hash with every entry in constant time,
so the answer takes as long whichever entry matches, or none.

## Answers

Errors are [Problem Details](rest-api.md#answers) with the `WWW-Authenticate` header of
[RFC 6750](https://www.rfc-editor.org/rfc/rfc6750), so OAuth clients understand them too.

| Case | Status | `code` | `WWW-Authenticate` |
| --- | --- | --- | --- |
| No token | 401 | `unauthenticated` | `Bearer` |
| An unknown or expired token, or another kind of `Authorization` | 401 | `unauthenticated` | `Bearer error="invalid_token"` |
| A valid token without the scope the route needs | 403 | `insufficient-scope`, with the scope in `scope` | `Bearer error="insufficient_scope", scope="render"` |
| A token in the address | 400 | `request-syntax` | `Bearer error="invalid_request"` |

A token in the address is refused first, on every route. Then a path that does not exist answers
404 and a wrong method 405, with or without a token; 401 and 403 come only on a route that exists
and takes the method. An expired token gets the same answer as an unknown one, so the answer does
not tell whether a guessed token once existed. Neither the answer nor the server's log ever holds the token or its hash.
The line of each request names the token's `name` in its field `token`
([operations and logs](operations.md)).

## Expiry, rotation and removal

The server reads `auth.tokens` when it starts. A change takes effect with the next start, which
ends the renders that run.

- **Expiry.** A token is valid through its last day, in UTC, and gets 401 from the next day on. At
  the start, the server logs a `token_expired` line at `warn` for each expired entry, with its name,
  and starts. Remove or renew the entry.
- **Rotation without a gap.** Make a new token under a new name, such as `reports-2027`, add its
  entry with the same scopes and restart. Give the new token to the application, then remove the
  old entry and restart again. Names are unique, so the new entry needs a name of its own.
- **Replacement at once.** Put the new hash into the old entry and restart. The old token gets
  401 from then on, also where the application has not switched yet.
- **Removal.** Remove the entry and restart. The token gets 401 from then on.
