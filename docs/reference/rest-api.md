---
title: REST API
description: The Pagestone REST API - starting the server, where it listens and its sign-in, its routes under /v1, sending a request as JSON or multipart with data sets, the PDF or a Problem Details answer with its status and request id, the time limit, the health routes and the OpenAPI document.
---

# REST API

The REST server prints a render request to a PDF for an application. It takes the same
[request](schemas.md) as the [command line](cli.md), renders it with the same engine and the same
[configuration](configuration.md), and answers with the same error codes.

## Starting the server

The npm package `pagestone` holds the server as the command `pagestone-server`, beside the
command line `pagestone`. The [container image](../getting-started/container.md) runs it. It
needs the print browser, installed once with `pagestone install-browser`
([the print browser](cli.md#the-print-browser)):

```bash
npx pagestone install-browser
npx pagestone-server
```

It takes no arguments. The [configuration](configuration.md) sets everything: the file
`PAGESTONE_CONFIG` names, then the `PAGESTONE_` variables, which win.

- **A wrong setting** stops the start with exit code 2, after it lists every wrong setting
  ([checked before the start](configuration.md#checked-before-the-start)), as does a wrong
  [branding](branding.md) variable or a logo file it cannot use. Every variable that starts with
  `PAGESTONE_SERVER_` must be a setting, and no variable may start with `PAGESTONE_AUTH_`. On
  Kubernetes, a Service named `pagestone-server` or `pagestone-auth` makes Kubernetes set such
  variables in every pod of its namespace: give it another name, or set
  `enableServiceLinks: false`.
- **An address beyond loopback without sign-in** stops the start with exit code 2 too
  ([where it listens](#where-it-listens)).
- **An expired token** does not stop the start: the server logs a `token_expired` line at `warn`
  per expired entry ([tokens](tokens.md#expiry-rotation-and-removal)).
- **A port in use** stops the start with exit code 1.

The server listens first, so `/healthz` answers at once, then starts the browser and checks it.
`/readyz` answers 503 until the browser passed its check, and again once the server shuts down. A
browser that does not start stops the server with exit code 1 ([printing](../concepts/printing.md)).
The server logs to standard error: a line when it starts, is ready and stops, one per request but
the health probes, and why it does not start or stops ([operations and logs](operations.md)).

`SIGTERM` and `SIGINT` stop the server. It takes no new connection and answers the requests it
has, those that wait for their turn too, each within the [time limit](#the-time-limit). A
connection still open 5 s after the time limit is ended. Give the server a grace period of at least
`limits.jobTimeoutMs` and 5 s before it is killed, longer when requests wait.

## Where it listens

The [server's settings](configuration.md#the-servers-settings) set the port and the address:
port 8080, the usual port of a web service besides 80, on `127.0.0.1` by default. The server
speaks plain HTTP; put a proxy in front of it for TLS.

**With sign-in**, the server may listen on any address. Sign-in is on once the configuration
sets `auth.tokens` ([tokens](tokens.md)): every route but the open ones then needs a token, on
loopback too, and `server.allowUnauthenticated` changes nothing.
Sign-in with OpenID Connect comes with [#35](https://github.com/eizedev/pagestone/issues/35).

**Without sign-in**, anyone who reaches the server can render with its time and memory. So it
listens on loopback by default, and refuses to start on any other address unless
`server.allowUnauthenticated` is `true`. Loopback is `localhost`, an address from `127.0.0.1`
to `127.255.255.255` written in full, `::1` and `::ffff:127.0.0.1`; every other address or host
name, `0.0.0.0` too, counts as beyond it. Set `server.allowUnauthenticated` only behind a proxy
that signs callers in, or on a network only trusted callers reach. Even on loopback, a web page
open in a browser on the same machine can send it requests and make it render. The server does
not check the `Host` header, so a page whose own name resolves to `127.0.0.1` can read the answers
too.

## Routes

| Method and path | Scope | What it does |
| --- | --- | --- |
| `POST /v1/render` | `render` | Renders the request and answers with the PDF. |
| `POST /v1/validate` | `render` | Checks the request against the [schemas](schemas.md) and answers `{ "valid": true }`, or the errors. It renders nothing and reads no data set: the data parts of a multipart body are not checked. |
| `GET /v1/openapi.json` | open | The [OpenAPI document](#the-openapi-document) of these routes. |
| `GET /healthz` | open | Whether the process answers: `{ "status": "ok" }`. It starts no browser. |
| `GET /readyz` | open | Whether the server takes renders: `{ "status": "ready" }`, or 503 with the code `not-ready` while the browser has not started or the server shuts down; `detail` names which, in fixed words. |

With sign-in, a route with a scope needs a token that has it ([tokens](tokens.md)); an open route
needs none.

A path the server does not have answers 404 with the code `not-found`, a route asked with another
method 405 with the code `method-not-allowed` and an `Allow` header. No answer of a route is to
be stored: each has `Cache-Control: no-store`. A request Node.js cannot read as HTTP at all is
answered by Node.js itself, without a body. Health probes use `GET`: `HEAD` answers 405.

## Sending a request

`/v1/render` and `/v1/validate` take the request in one of two forms:

- **JSON**, with `Content-Type: application/json`: the request as the
  [request schema](schemas.md) describes it, data sets inline in `content`.
- **Multipart**, with `Content-Type: multipart/form-data`: the request as JSON in a part named
  `request`, and the content of each data set without `content` in a part named after it
  ([data](../concepts/data.md)). A name may have only one part, and a data set named `request`
  sends its content inline. A part sent as text, without a file name, must be UTF-8 and hold no
  replacement character (U+FFFD), or the answer is 400 `request-syntax`: the server cannot tell the
  two apart. Send such data, and the request too if it must, as a file part, which the data's own
  check reads ([data](../concepts/data.md#errors)). `/v1/render` answers 422 with the
  code `content` for a part whose name the request does not have, and for a data set without
  content or part.

```bash
curl --fail-with-body --json @request.json http://127.0.0.1:8080/v1/render --output report.pdf
curl --fail-with-body --form 'request=<request.json' --form 'services=@services.csv' \
  http://127.0.0.1:8080/v1/render --output report.pdf
```

On an error, curl writes the problem into `report.pdf` and exits with code 22; `--json` needs curl
7.82 or later.

Images stay inline in the request, as base64. The server reads no file path and fetches no address
a request names.

The body is at most `limits.requestBytes`, 64 MiB by default
([the size of a request](../concepts/limits.md#the-size-of-a-request)). A body whose
`Content-Length` says more is refused before it is read; a body without one is counted as it
arrives, and refused once it is over. The server answers at once and lets the rest of the body
flow on unread for at most 2 s, then ends the connection. A body of another type is refused before it is read.

## Answers

A rendered request answers 200 with the PDF, `Content-Type: application/pdf`. Every error of a
route answers
with [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) Problem Details,
`Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Unprocessable Content",
  "status": 422,
  "code": "request-invalid",
  "detail": "The request is not a valid render request.",
  "requestId": "q3Zr8mT0aXw",
  "errors": [{ "path": "/report", "schemaPath": "request-1.json#/required", "code": "required", "message": "Is missing.", "hint": "The report, as the report schema describes it." }]
}
```

`code` is what a program matches on: it is the same on every installation, and `type` is always
`about:blank`. `requestId` is the id of the request, also in the `X-Request-Id` header of every
answer and on the server's [log line](operations.md#correlation): quote it when you report a
problem. `detail` is the `message` of the [command line's](cli.md#errors) JSON, and the other
fields are its fields where the error has them: `path`, `hint`, `docs`, `errors`, `budget` and
`issues`. `insufficient-scope` adds `scope`, the scope the route needs.

| Status | When |
| --- | --- |
| 400 | the body or its part `request` is not JSON in UTF-8, or the multipart cannot be read, has no part `request`, has a name twice or a part sent as text that is not UTF-8: `request-syntax`. The same for a token in the address. |
| 401 | with sign-in, no token, or an unknown or expired one: `unauthenticated` ([tokens](tokens.md#answers)) |
| 403 | with sign-in, a token without the scope the route needs: `insufficient-scope` |
| 413 | the body is over `limits.requestBytes`: `request-too-large` |
| 415 | the body is neither JSON nor multipart: `request-media-type` |
| 422 | the request does not match the schemas (`request-invalid`), or cannot be rendered as sent: the codes of the [data](../concepts/data.md#errors), the [blocks](blocks.md), the [templates](../concepts/templates.md), the [print budget](../concepts/limits.md) and `job-timeout` |
| 503 | the print engine failed on its own: `launch`, `sandbox` and `unsafe`, which the operator fixes ([printing](../concepts/printing.md)), and `crash` and `closed`, after which a later request may succeed |
| 500 | an error nobody planned for: `internal`. It names the kind of error and nothing of the request |

## The time limit

The server renders one request at a time; the others wait in the order they came. A request
waits and renders within `limits.jobTimeoutMs`, 60 s by default
([the time limit of a render](../concepts/index.md#the-time-limit-of-a-render)), so a caller waits
at most that long for its answer, counted from when its body has been read. Past it, the answer
is 422 with the code `job-timeout`; its `detail` says whether the request was still waiting for its
turn or which step was running. A caller that goes away while it waits leaves the wait list; a
render that has started runs to its end.

How many renders run at once, how many may wait, and the answer for a full wait list come with
[#33](https://github.com/eizedev/pagestone/issues/33).

## The OpenAPI document

`GET /v1/openapi.json` answers with an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0)
document of these routes, their bodies and every status they answer with. With sign-in, it names
the token each route needs and the answers 401 and 403. Its title is the
[branding](branding.md) setting `name`. It refers to the request schema by its `$id`, below the
branding setting `schemaBaseUrl`. The server does not serve the schemas yet
([#39](https://github.com/eizedev/pagestone/issues/39)); they are published with the
[schemas](schemas.md).
