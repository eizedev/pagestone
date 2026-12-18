---
title: REST API
description: The Pagestone REST API - starting the server, its routes under /v1, sending a request as JSON or multipart with data sets, the PDF or a Problem Details answer with its status, the time limit, the health routes and the OpenAPI document.
---

# REST API

The REST server prints a render request to a PDF for an application. It takes the same
[request](schemas.md) as the [command line](cli.md), renders it with the same engine and the same
[configuration](configuration.md), and answers with the same error codes. This page lists how it
starts, its routes, what it takes and what it answers.

## Starting the server

The npm package `pagestone` holds the server as the program `dist/server/bin.js`. It needs the
print browser, installed once with `pagestone install-browser`
([the print browser](cli.md#the-print-browser)):

```bash
node node_modules/pagestone/dist/server/bin.js
```

It takes no arguments. The [configuration](configuration.md) sets everything: the file
`PAGESTONE_CONFIG` names, then the `PAGESTONE_` variables, which win. The
[server's settings](configuration.md#the-servers-settings) set where it listens: port 8080 on
127.0.0.1 by default.

- **A wrong setting** stops the start with exit code 2, after it lists every wrong setting
  ([checked before the start](configuration.md#checked-before-the-start)), as does a wrong
  [branding](branding.md) variable.
- **An address beyond loopback**, such as `0.0.0.0`, stops the start with exit code 2 too. The
  server has no sign-in yet ([#34](https://github.com/eizedev/pagestone/issues/34),
  [#35](https://github.com/eizedev/pagestone/issues/35)), so anyone who reaches it could render
  with its time and memory. Set `server.allowUnauthenticated` to `true` only behind a proxy that
  signs callers in, or on a network only trusted callers reach.
- **A port in use** stops the start with exit code 1.

The server listens first, so `/healthz` answers at once, then starts the browser and checks it.
`/readyz` answers 503 until the browser passed its check. A browser that does not start stops the
server with exit code 1 and the reason on standard error
([printing](../concepts/printing.md)).

`SIGTERM` and `SIGINT` stop the server. It takes no new connection, lets the renders that run
finish, then closes the browser.

## Routes

| Method and path | What it does |
| --- | --- |
| `POST /v1/render` | Renders the request and answers with the PDF. |
| `POST /v1/validate` | Checks the request against the [schemas](schemas.md) and answers `{ "valid": true }`, or the errors. It renders nothing and reads no data set. |
| `GET /v1/openapi.json` | The [OpenAPI document](#the-openapi-document) of these routes. |
| `GET /healthz` | Whether the process answers: `{ "status": "ok" }`. It starts no browser. |
| `GET /readyz` | Whether the server takes renders: `{ "status": "ready" }`, or 503 with the code `not-ready`. |

A path the server does not have answers 404 with the code `not-found`, a route asked with another
method 405 with the code `method-not-allowed` and an `Allow` header. No answer is to be stored:
each has `Cache-Control: no-store`.

## Sending a request

`/v1/render` and `/v1/validate` take the request in one of two forms:

- **JSON**, with `Content-Type: application/json`: the request as the
  [request schema](schemas.md) describes it, data sets inline in `content`.
- **Multipart**, with `Content-Type: multipart/form-data`: the request as JSON in a part named
  `request`, and the content of each data set without `content` in a part named after it
  ([data](../concepts/data.md)). A part for a name the request does not have is an error.

```bash
curl --fail-with-body --json @request.json http://127.0.0.1:8080/v1/render --output report.pdf
curl --fail-with-body --form 'request=<request.json' --form 'services=<services.csv' \
  http://127.0.0.1:8080/v1/render --output report.pdf
```

Images stay inline in the request, as base64. The server reads no file path and fetches no address
a request names.

The body is at most `limits.requestBytes`, 64 MiB by default
([the size of a request](../concepts/limits.md#the-size-of-a-request)). A body whose
`Content-Length` says more is refused before it is read; a body without one is counted as it
arrives.

## Answers

A rendered request answers 200 with the PDF, `Content-Type: application/pdf`. Every error answers
with [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) Problem Details,
`Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Unprocessable Entity",
  "status": 422,
  "code": "request-invalid",
  "detail": "The request is not a valid render request.",
  "errors": [{ "path": "/report", "schemaPath": "request-1.json#/required", "code": "required", "message": "Is missing.", "hint": "..." }]
}
```

`code` is what a program matches on: it is the same on every installation, and `type` is always
`about:blank`. `detail` is the `message` of the [command line's](cli.md#errors) JSON, and the other
fields are its fields where the error has them: `path`, `hint`, `docs`, `errors`, `budget` and
`issues`.

| Status | When |
| --- | --- |
| 400 | the body is not JSON in UTF-8, or its multipart cannot be read or has no part `request`: `request-syntax` |
| 413 | the body is over `limits.requestBytes`: `request-too-large` |
| 415 | the body is neither JSON nor multipart: `request-media-type` |
| 422 | the request does not match the schemas (`request-invalid`), or cannot be rendered as sent: the codes of the [data](../concepts/data.md#errors), the [blocks](blocks.md), the [templates](../concepts/templates.md), the [print budget](../concepts/limits.md) and `job-timeout` |
| 503 | the print engine failed on its own, such as a browser that crashed: the codes of [printing](../concepts/printing.md). Try again later |
| 500 | an error nobody planned for: `internal`. It names the kind of error and nothing of the request |

## The time limit

The server renders one request at a time; the others wait in the order they came. A request
waits and renders within `limits.jobTimeoutMs`, 60 s by default
([the time limit of a render](../concepts/index.md#the-time-limit-of-a-render)), so a caller waits
at most that long for its answer. Past it, the answer is 422 with the code `job-timeout`; its
`detail` says whether the request was still waiting for its turn or which step was running.

How many renders run at once, how many may wait, and the answer for a full wait list come with
[#33](https://github.com/eizedev/pagestone/issues/33).

## The OpenAPI document

`GET /v1/openapi.json` answers with an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0)
document of these routes, their bodies and every status they answer with. Its title is the
[branding](branding.md) setting `name`. It refers to the request schema by its `$id`, below the
branding setting `schemaBaseUrl`.
