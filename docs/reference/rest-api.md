---
title: REST API
description: The Pagestone REST API - starting the server, where it listens and its sign-in, its routes under /v1 and for MCP clients, sending a request as JSON or multipart with data sets, the PDF or a Problem Details answer with its status and request id, the time limit, jobs for large reports, the health routes, the JSON Schemas and the docs it serves, and the OpenAPI document.
---

# REST API

The REST server prints a render request to a PDF for an application. It takes the same
[request](schemas.md) as the [command line](cli.md), renders it with the same engine and the same
[configuration](configuration.md), and answers with the same error codes.

## Starting the server

The npm package `pagestone` holds the server as the command `pagestone-server`, beside the
command line `pagestone`. The [container image](../getting-started/container.md) runs it with its
browser. From npm, it needs the print browser, which it never downloads during a request. Install
it with `pagestone install-browser`, or set `PAGESTONE_BROWSER_AUTO_INSTALL=true`, and the server
installs it at its start, before `/readyz` answers ready. Without either, a server without the
browser stops, and its log line lists these ways ([the print browser](cli.md#the-print-browser)):

```bash
npx pagestone install-browser
npx pagestone-server
```

On Linux, the browser also needs some [system libraries](cli.md#libraries-on-linux). To run it as
a systemd service, with its own user and the jobs' folder, see
[the npm server as a service](../getting-started/service.md).

It takes no arguments but `--help`, which prints its usage, and `--version`, which prints its
version, each without starting it. Any other argument stops it with exit code 2 and says so,
rather than start a server that ignores the argument. The [configuration](configuration.md) sets
everything: the file `PAGESTONE_CONFIG` names, then the `PAGESTONE_` variables, which win.

- **A wrong setting** stops the start with exit code 2, after it lists every wrong setting
  ([checked before the start](configuration.md#checked-before-the-start)), the
  [branding](branding.md) and the locale among them. Every
  variable under the prefix of a group of settings, such as `PAGESTONE_SERVER_` or
  `PAGESTONE_BRANDING_`, must be a setting, and no variable may start with `PAGESTONE_AUTH_`. On
  Kubernetes, a Service named after a group, such as `pagestone-server`, `pagestone-branding` or
  `pagestone-auth`, makes Kubernetes set such variables in every pod of its namespace: give it
  another name, or set `enableServiceLinks: false`. Any other `PAGESTONE_` variable nothing reads,
  such as `PAGESTONE_PORT`, does not stop the start: the server warns of it.
- **An address beyond loopback without sign-in** stops the start with exit code 2 too
  ([where it listens](#where-it-listens)). With `server.allowUnauthenticated` set, so do webhooks
  that are on while `webhooks.allowedHosts` is empty, and the sandbox level `setuid` without
  `server.allowUnauthenticatedSetuid`, also on loopback behind a proxy
  ([running without sign-in](#running-without-sign-in)).
- **An expired token** does not stop the start: the server logs a `token_expired` line at `warn`
  per expired entry ([tokens](tokens.md#expiry-rotation-and-removal)).
- **A port in use**, or a [`jobs.dir`](#jobs) it cannot use, stops the start with exit code 1.

The server listens first, so `/healthz` answers at once, then starts the browser and checks it,
and reads the keys of its [issuers](tokens.md#the-issuers-keys). `/readyz` answers 503 until the
browser passed its check and, with issuers but no static token, the keys of one of them are read.
It also answers 503 while the browser has work that ran past its time limit
([the time limit of a render](../concepts/index.md#the-time-limit-of-a-render)), and once the
server shuts down. A browser that does not start stops the server with exit code 1
([printing](../concepts/printing.md)).
The server logs to standard error: a line when it starts, is ready and stops, one per request except
the health probes, and why it does not start or stops ([operations and logs](operations.md)).

`SIGTERM` and `SIGINT` stop the server. It takes no new connection and answers the requests it
has, those that wait for their turn too, each within the [time limit](#the-time-limit). A
connection still open 5 s after the time limit is ended. Give the server a grace period of at least
`limits.jobTimeoutMs` and 5 s before it is killed, longer when requests wait. Then it cancels its
[jobs](#jobs) and removes their PDFs.

## Where it listens

The [server's settings](configuration.md#the-servers-settings) set the port and the address:
port 8080, the usual port of a web service besides 80, on `127.0.0.1` by default. The server
speaks plain HTTP; put a proxy in front of it for TLS.

**With sign-in**, the server may listen on any address. Sign-in is on once the configuration
sets `auth.tokens` or `auth.issuers` ([tokens](tokens.md)): every route but the open ones then
needs a token, on loopback too, and `server.allowUnauthenticated` changes nothing.

**Without sign-in**, anyone who reaches the server can render with its time and memory. So it
listens on loopback by default, and refuses to start on any other address unless
`server.allowUnauthenticated` is `true` ([running without sign-in](#running-without-sign-in)).

**Behind a proxy**, set `server.publicUrl` to the address callers reach, such as
`https://reports.example.com`, with the path the proxy serves the server under, if any. The server
names it in the links it returns, in its [start page](mcp.md#the-start-page), in a
[webhook](webhooks.md#the-message) and as its
[sign-in resource](mcp.md#signing-in-from-an-mcp-client). Its path also comes first in a new job's
`Location` and in the redirects of `/mcp` and of the docs. Its host passes the
[Host check](#host-and-origin). The proxy must pass on the `Host` the caller sent, such as nginx
with `proxy_set_header Host $host`, not its own name for the server. The server's log then has
the proxy's address for every caller ([the log's settings](operations.md#settings)); the
`X-Request-Id` it answers with ties a line to the proxy's own log, where the proxy logs it.

### Running without sign-in { #running-without-sign-in }

The server runs without sign-in when the configuration sets neither `auth.tokens` nor
`auth.issuers`. On loopback, its default address, that needs no further setting. Loopback is
`localhost`, an address from `127.0.0.1` to `127.255.255.255` written in full, `::1` and
`::ffff:127.0.0.1`. Every other address or host name, `0.0.0.0` too, counts as beyond it. There the
server starts only when `server.allowUnauthenticated` is `true` (the variable
`PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED`). It then writes a `no_sign_in` line at `warn` at every
start, and its `started` line says `auth` `none` ([events](operations.md#events)). With
`webhooks.enabled` on, it also needs `webhooks.allowedHosts`. Without that list, anyone who
reaches the server could have it send signed `POST` requests to any public `https` address. So the
server does not start, and its message names both ways out: list the hosts, or set up sign-in.

With the [sandbox level](../concepts/printing.md#the-sandbox-level) `setuid`, the browser may print
without its filter of system calls, and anyone who reaches such a server could hand it what to
print. At this level, a server on loopback counts as reached from other machines too when
`server.publicUrl` or `server.allowedHosts` names a host beyond loopback: a proxy or another
container that forwards callers to it needs one. Such a server without sign-in does not start, and
its message names three ways out:

- Set up sign-in.
- Listen on loopback without those two settings, only where no proxy or other machine reaches the
  server. In a container, only the container itself reaches it then.
- Set `server.allowUnauthenticatedSetuid` to `true`
  (`PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED_SETUID`). The server then starts, and writes an
  `open_setuid` line at `warn` at its start and every hour while it runs.

A proxy on the same machine that sends a loopback `Host` needs neither setting, so Pagestone cannot
see it. That is why a server at this level without sign-in on loopback writes a
`setuid_without_sign_in` line at `warn` at its start. Behind such a proxy, the loopback way out is
wrong, and sign-in is the right one. With `server.allowUnauthenticatedSetuid`, the operator accepts
that every caller who reaches the server can run content in a browser with one layer of its
sandbox missing, on a kernel that may have known bugs. Webhooks on such a server still need
`webhooks.allowedHosts`, with no setting to skip it.

Set `server.allowUnauthenticated`, and `server.allowUnauthenticatedSetuid` with it, only behind a proxy that signs callers in, or on a network only
trusted callers reach. Even on loopback, every program on the same machine can send the server
requests and make it render. A web page open in a current browser there can neither make it render nor
read an answer ([Host and Origin](#host-and-origin)). Whoever
opens the start page can have it print the [examples](mcp.md#examples-on-the-start-page);
`server.examples` set to `off` takes them away.

Without sign-in, the server knows callers only by their address, and a job only by its id:

- **A job's id is its only secret.** Whoever has it can read the job's status, fetch its PDF and
  cancel it until it expires. The id is 128 random bits. Treat a job's address, its webhook message
  and the log lines that name it as you treat the PDF.
- **One caller can use up the limits of all.** `jobs.maxPerOwner` and `jobs.maxLinkedPerOwner`
  count the jobs of all callers together, so the others get 429 until that caller's jobs end.
- **Behind a proxy, all callers share one address.** The server tells callers apart only by their
  address, for their turns in the wait list and for `notifications/cancelled` over MCP. Behind a
  proxy, every request comes from the proxy's address ([capacity](operations.md#capacity)).
- **The proxy sets the limits per caller.** The server has no rate limit and no list of allowed
  networks. Behind a proxy, rate limits and network limits belong to the proxy.

With sign-in, the owner of jobs and calls is a static token, by its `owner` or else its name, or the
issuer and subject of an OpenID Connect access token. The table shows what that changes:

| | Without sign-in | With sign-in (tokens or OpenID Connect) |
| --- | --- | --- |
| Render and validate | Anyone who reaches the server | A token with the scope `render` |
| A job's status, PDF and cancel | Anyone with its id | Only its owner; 404 to others |
| A [linked PDF](mcp.md#the-pdf) of an MCP call | Anyone with the link, for its hour | The same: the key in the link is the permission |
| [Webhooks](webhooks.md), where `webhooks.enabled` is `true` | Anyone can have the server send signed `POST` requests to port 443 of a public `https` host, or to one of `webhooks.allowedHosts` where set ([what a webhook may reach](webhooks.md#what-a-webhook-may-reach)). Beyond loopback, the server does not start without that list. All callers share one turn | A token with `render` can; deliveries take turns per owner |
| [MCP over HTTP](mcp.md#over-http), cancelling included | Anyone; a cancel stops any client's call with the same id from the same address | A token with `render`; a cancel stops only the owner's calls from the same address |
| `jobs.maxPerOwner`, `jobs.maxLinkedPerOwner`, turns in the wait list | All callers count as one; turns per address | Per owner |
| [Scopes](tokens.md) | None checked | Checked per route; an issuer's token gets them from its claims |
| [Open routes](#routes), where served: `/`, `/examples/` (never with sign-in), `/docs/`, `/healthz`, `/readyz`, `/v1/openapi.json`, `/v1/schemas/`, `/v1/webhook-keys`, `/v1/downloads/{key}` | Open | Open; with issuers, the resource's metadata too |
| [Host and Origin](#host-and-origin), on every route but `/healthz` and `/readyz` | Checked | Checked |
| The caller in a request's [line](operations.md#lines) | `address` only | `address`, and `token` (the token's name) or `issuer` and `subject` |

A line has `address` unless `log.address` is `off`. To stop running open, set `auth.tokens` or
`auth.issuers` ([tokens](tokens.md)).

### Host and Origin

Every route but the health probes `/healthz` and `/readyz` checks two headers, before the sign-in
and the body, and the checks cannot be turned off:

- The `Host` must name the server: `localhost`, `127.0.0.1`, `[::1]`, the address it listens on
  unless that is all addresses (`0.0.0.0`), the host of `server.publicUrl`, or one of
  `server.allowedHosts`, written as there: without a trailing dot. Ports are not compared.
- A request with an `Origin` header, which a browser sends with a page's request, is refused.

Both get 403 (`host-refused`, `origin-refused`); only a path the server does not have, or a
method a route does not take, is answered first, with 404 or 405. So a web page's request is
refused before it renders, and a page whose own name resolves to the server's address cannot read
the answers. The checks keep browsers out, not programs: a program sets the `Host` it likes, and
only [sign-in](tokens.md) tells callers apart.

A link needs no `Origin`, so the [examples](mcp.md#examples-on-the-start-page), which print on a
link, also refuse a browser that comes from another site or fetches ahead of a click.

**`server.allowedHosts`** lists more host names callers may use (up to 256; in
`PAGESTONE_SERVER_ALLOWED_HOSTS` separated by commas). A caller needs it when it names the server
by anything but a loopback name or `server.publicUrl`. Examples are the server's service name on a
Compose network, as in `http://pagestone:8080`, a Kubernetes service name such as
`pagestone.reports.svc`, and a second name besides the public one. Each entry is one exact name or
address, with no wildcard; an international name is written in its `xn--` form, and an address
that means all addresses, such as `0.0.0.0`, lets nothing through. The probes are left out because
a platform's health check names the server by an address no setting knows, such as the address of
a Kubernetes pod.

## Connections

Four settings keep callers from holding the server's connections. A caller could otherwise send a
request slowly, leave an answer unread, or open many connections, until the server runs out of
sockets or memory.

| Setting | Default | What it protects |
| --- | --- | --- |
| `server.headersTimeoutMs` | 15 s | A request's headers must arrive within it. A caller that sends them a byte at a time cannot hold a connection. |
| `server.requestTimeoutMs` | 120 s | The whole request, body included, must arrive within it. At this default, the largest body `limits.requestBytes` allows, 64 MiB, needs about 4.5 Mbit/s. |
| `server.stallTimeoutMs` | 60 s | A caller must take some of its answer within it. An answer nobody takes would hold its memory and its place. Each part taken starts the time anew, so a slow download gets the whole answer, however long it takes. |
| `server.maxConnections` | 1024 | The server holds at most this many connections at once. It closes a new one past them at once, without an answer. |

A request past `server.headersTimeoutMs` or `server.requestTimeoutMs` gets 408 without a body, from
Node.js rather than the server's routes, and its connection closes. Both limits end once the
request has arrived: the render then has its own [time limit](#the-time-limit). An answer past
`server.stallTimeoutMs` breaks off, since its status is sent already; its
[log line](operations.md#lines) has the `reason` `stalled`. That limit holds for every answer: a
PDF, a job's result, `/mcp` and the docs. The server checks once a second, so each limit may act up
to a second late. None can be turned off. `server.headersTimeoutMs` may not be
longer than `server.requestTimeoutMs`, since the headers are part of the request; the server does
not start with such settings.

- Raise `server.requestTimeoutMs` when callers send large bodies over slow links, or when you raise
  `limits.requestBytes`.
- Raise `server.stallTimeoutMs` when a caller, or a proxy that passes answers on as its own caller
  reads them, pauses longer than a minute in the middle of a download.
- Raise `server.maxConnections` when many callers reach the server directly rather than through a
  proxy. Each connection takes one of the open files the system allows the process.
- The cap counts every connection: a proxy's idle ones and the health probes too. Leave room for
  the probes where the platform restarts the server when they fail.

When the server closes new connections because it holds `server.maxConnections`, its log says so at
`warn` ([`connections_full`](operations.md#events)): at the first one, then once a minute while
more come. An idle connection that a caller keeps alive for its next request closes after 5 s; a
proxy in front should close its own idle connections to the server sooner.

## Routes

| Method and path | Scope | What it does |
| --- | --- | --- |
| `POST /v1/render` | `render` | Renders the request and answers with the PDF. Neither [stays on the server](../concepts/index.md#what-stays-on-the-server). |
| `POST /v1/jobs` | `render` | Checks the request against the [schemas](schemas.md) and renders it as a [job](#jobs): answers 202 at once, with the job's status. A `Webhook-Url` header asks for a [webhook](webhooks.md). |
| `GET /v1/jobs/{id}` | `render` | The status of a job. |
| `GET /v1/jobs/{id}/result` | `render` | The PDF of a job that succeeded. |
| `DELETE /v1/jobs/{id}` | `render` | Cancels a job that waits or runs, or removes a finished one with its PDF: 204. |
| `POST /mcp` | `render`; with uploads on, any [scope](tokens.md#scopes) | The [MCP endpoint](mcp.md#over-http) for AI clients. |
| `GET /v1/downloads/{key}` | open | The PDF an [MCP tool linked](mcp.md#the-pdf), by the key in its link. |
| `POST /v1/validate` | `render` | Checks the request against the [schemas](schemas.md), then reads its data sets, inline or as parts, and renders its blocks as `/v1/render` does, without printing. Answers `{ "valid": true }` with its `warnings`, if any, or the errors. It takes its turn and keeps to the [time limit](#the-time-limit) as a render does, and leaves diagrams, which it does not draw or measure, and the template's own run to the render. |
| `GET /v1/reports` | `render` | The [reports on the server](../concepts/reports.md#the-list) a request can name, each with the values and data it takes: `{ "reports": [...] }`. Empty without any. |
| `GET /v1/templates` | `render`, or with uploads on also `reports:create`, `reports:change` or `reports:manage` | The [templates](templates.md#the-list) a request can name: `{ "templates": [...] }`. |
| `/v1/reports/...`, `/v1/trash/reports...` | [by route](#uploaded-reports) | With uploads on: upload, change, share and delete [reports of your own](../concepts/uploaded-reports.md). |
| `GET /v1/openapi.json` | open | The [OpenAPI document](#the-openapi-document) of these routes. |
| `GET /v1/schemas/` | open | The [JSON Schemas](#the-schemas) it serves: `{ "schemas": [{ "file": "report-1.json", "$id": "..." }] }`. |
| `GET /v1/schemas/<file>` | open | One [JSON Schema](#the-schemas), such as `/v1/schemas/request-1.json`. |
| `GET /v1/webhook-keys` | open | The public keys that [verify a webhook](webhooks.md#verifying-a-webhook), where webhooks are on: `{ "keys": ["whpk_..."] }`. |
| `GET /docs/` | open | The [docs](#the-docs) that come with the container image, where the server serves them. |
| `GET /` | open | The [start page](mcp.md#the-start-page), unless `server.startPage` is `off`. |
| `GET /examples/<name>.pdf`, `GET /examples/<name>.json` | open | Without sign-in, unless `server.examples` or `server.startPage` is `off`: an [example of the start page](mcp.md#examples-on-the-start-page), printed, or its request. |
| `GET /.well-known/oauth-protected-resource/mcp` | open | With issuers, the [resource's metadata](mcp.md#signing-in-from-an-mcp-client) (RFC 9728). |
| `GET /healthz` | open | Whether the process answers: `{ "status": "ok" }`. It starts no browser. |
| `GET /readyz` | open | Whether the server takes renders: `{ "status": "ready" }`, with `issuersNotLoaded`, the number of issuers whose keys are not read yet, if any. It answers 503 with the code `not-ready` while the browser has not started or has work that ran past its time limit. It also does so while no issuer's keys are read on a server without static tokens, and once the server shuts down. `detail` names which, in fixed words. |

With sign-in, a route with a scope needs a token that has it ([tokens](tokens.md)); an open route
needs none.

No setting switches off `/v1/render`, `/v1/validate`, `/v1/reports`, `/v1/templates`, the job routes, `/mcp`,
`/v1/downloads/`, `/v1/openapi.json`, `/v1/schemas/` or the health probes. The other routes come and go with
their setting, as the table says. To keep a route from callers, block its path in the proxy before the server.

A path the server does not have answers 404 with the code `not-found`, a route asked with another
method 405 with the code `method-not-allowed` and an `Allow` header. Every answer but a schema
has `Cache-Control: no-store`, since none is to be stored; a schema has `no-cache`, so a cache may
keep it ([the schemas](#the-schemas)). A request Node.js cannot read as HTTP at all is answered by
Node.js itself, without a body. `HEAD` answers 405 on every route, so health probes use `GET`.

## Sending a request

`/v1/render`, `/v1/jobs` and `/v1/validate` take the request in one of two forms:

- **JSON**, with `Content-Type: application/json`: the request as the
  [request schema](schemas.md) describes it, data sets inline in `content`.
- **Multipart**, with `Content-Type: multipart/form-data`: the request as JSON in a part named
  `request`, and the content of each data set without `content` in a part named after it
  ([data](../concepts/data.md)). A name may have only one part, and a data set named `request` sends
  its content inline. A body has at most one part more than the [data sets](schemas.md#limits) a
  request may have, 51; the server counts them before it reads any. The boundary has at most 70
  characters, as RFC 2046 allows, and the headers of a part at most 16 KiB. A part sent as text,
  without a file name, must be UTF-8 and hold no replacement character (U+FFFD), or the answer is
  400 `request-syntax`: the server cannot tell the two apart. Send such data, and the request too if
  it must, as a file part, which the data's own check reads ([data](../concepts/data.md#errors)).
  `/v1/render` answers 422 with the code `data-content` for a part whose name the request does not have,
  and for a data set without content or part.

```bash
curl --fail-with-body --json @request.json http://127.0.0.1:8080/v1/render --output report.pdf
curl --fail-with-body --form 'request=<request.json' --form 'services=@services.csv' \
  http://127.0.0.1:8080/v1/render --output report.pdf
```

On an error, curl writes the problem into `report.pdf` and exits with code 22; `--json` needs curl
7.82 or later.

The `report` of a request may be the name of a
[report on the server](../concepts/reports.md#rendering-a-report-by-its-name). The request then holds
only values and data, here with the data as a part:

```bash
curl --fail-with-body --form 'sla=@sla.csv' --form 'request={"schemaVersion": 1,
  "report": "monthly-sla", "values": {"customer": "Example Ltd", "status": "met"}}' \
  http://127.0.0.1:8080/v1/render --output sla.pdf
```

Images stay inline in the request, as base64. The server reads no file path and fetches no address
a request names.

The body is at most `limits.requestBytes`, 64 MiB by default
([the size of a request](../concepts/limits.md#the-size-of-a-request)). A body whose
`Content-Length` says more is refused before it is read; a body without one is counted as it
arrives, and refused once it is over. The server answers at once and lets the rest of the body
flow on unread for at most 2 s, then ends the connection. A body of another type is refused before it is read.

## Answers

A rendered request answers 200 with the PDF, `Content-Type: application/pdf`. A PDF that printed
with [warnings](problems.md#how-warnings-arrive) says so in two headers: `Report-Warnings-Count`,
how many, and `Report-Warnings`, an RFC 9651 list of the first 20 codes, each with its path:

```text
Report-Warnings-Count: 1
Report-Warnings: chart-labels-skipped;path="/report/sections/0/blocks/1/category"
```

`/v1/validate` lists the same warnings in full, with their messages and hints. The headers hold no
messages, and neither does the log: the [status of a job](#jobs) does, such as which limit kept a
table whole. For a [wide table](../concepts/tables.md#wide-tables), the check can warn with another
code than the render. Every error of a route answers with [RFC
9457](https://www.rfc-editor.org/rfc/rfc9457) Problem Details, `Content-Type:
application/problem+json`:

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
`about:blank`. The [problems](problems.md) page lists every code with what to do, and `docs` links
its entry. `requestId` is the id of the request, also in the `X-Request-Id` header of every
answer and on the server's [log line](operations.md#correlation): quote it when you report a
problem. `detail` is the `message` of the [command line's](cli.md#errors) JSON, and the other
fields are its fields where the error has them: `path`, `hint`, `docs`, `errors`, `budget`,
`issues`, `step` and `warnings`. `insufficient-scope` adds `scope`, the scope the route needs.

| Status | When |
| --- | --- |
| 400 | the body or its part `request` is not JSON in UTF-8: `request-syntax`. The same for a multipart body that cannot be read, has no part `request` or more than 51 parts. It also applies to a boundary over 70 characters, part headers over 16 KiB, a name twice, or a text part that is not UTF-8. The same for a token in the address. |
| 401 | with sign-in, no token, or an unknown or expired one: `sign-in-required` ([tokens](tokens.md#answers)) |
| 403 | with sign-in, a token without the scope the route needs: `insufficient-scope`; on every route but the health probes, a foreign `Host` or any `Origin`: `host-refused`, `origin-refused` ([Host and Origin](#host-and-origin)) |
| 404 | a path the server does not have (`not-found`), or a [job](#jobs) that does not exist, expired or is another caller's (`job-not-found`) |
| 409 | a [job](#jobs) has no PDF: `job-not-finished` while it waits or runs, `job-no-result` once it failed or was cancelled |
| 413 | the body is over `limits.requestBytes`: `request-too-large` |
| 415 | the body is neither JSON nor multipart: `request-media-type` |
| 422 | the request does not match the schemas (`request-invalid`), or cannot be rendered as sent: the codes of the [data](../concepts/data.md#errors), the [blocks](blocks.md), the [templates](../concepts/templates.md), the [print budget](../concepts/limits.md), `job-timeout` and `render-warnings`, except the crashes under 503. A job's refused [webhook](webhooks.md#asking-for-one) gets 422 too. `POST /v1/jobs` answers 422 only for the schemas and the webhook; the other codes end the [job](#jobs) `failed` |
| 429 | `server-busy`, with `Retry-After`: the [wait list](#the-time-limit) has no room, or the render routes hold all the bodies they may. Or a request could not finish in time, or a limit of the [jobs](#jobs) is reached |
| 500 | an error nobody planned for: `internal-error`. It names the kind of error and nothing of the request |
| 503 | the print engine failed on its own: `browser-missing`, `browser-launch`, `browser-sandbox` and `browser-unsafe`, which the operator fixes ([printing](../concepts/printing.md)), and `print-crash`, `print-closed`, `template-crash` and `diagram-aborted`, after which a later request may succeed. A new [job](#jobs) that came while the server stops gets `server-stopping`, and one whose request could not be kept in `jobs.dir` gets `jobs-store-full`. With issuers, also `sign-in-unavailable` with `Retry-After`: the keys of the token's issuer have not been read yet ([OpenID Connect](tokens.md#the-issuers-keys)) |

## The time limit

The server runs as many renders at once as fit in its container
([capacity](operations.md#capacity)), and a check of `/v1/validate` counts as one; the others wait
for their turn. Callers take turns, so one
caller who sends many requests holds up no one else. A request waits and renders within
`limits.jobTimeoutMs`, 60 s by default
([the time limit of a render](../concepts/index.md#the-time-limit-of-a-render)), so a caller waits
at most that long for its answer, counted from when its body has been read. Past it, the answer
is 422 with the code `job-timeout`. Its `step` says whether the request was still waiting for its
turn (`queue`) or which step was running: `data`, `diagrams`, `blocks`, `template` or `print`.
Its `detail` says the same in words. Its `hint` names `limits.jobTimeoutMs`, and for a render it
points to [jobs](#jobs), which have their own limit, `jobs.timeoutMs`. A caller that goes away
while it waits leaves the wait list; a render that has started runs to its end.

A request that cannot be served in time gets 429 `server-busy` at once, before its body is read, or
right after it if the wait list filled meanwhile:

- when `limits.concurrency.waitList` requests wait already, or `limits.concurrency.waitPerCaller`
  of its own caller;
- when its wait, estimated from the renders that start before it and the last renders' times,
  plus one render would pass `limits.jobTimeoutMs`. A request that finds a render free always renders;
- when `/v1/render` and `/v1/validate` together hold as many requests as the server renders and
  lets wait: the slots and `limits.concurrency.waitList` more. Each holds its body in memory from
  its first byte until its answer is written
  ([the defaults and their reasons](operations.md#the-defaults-and-their-reasons)).

Its `Retry-After` estimates the seconds until its turn would come
([capacity](operations.md#capacity)); for the last reason it is the time until a slot comes free,
not until other callers' bodies have arrived. Send the request
again after that, or send it as a [job](#jobs), which waits without a connection; the `hint` of a
render's answer says so.

## Jobs

A report that takes longer than a caller can wait renders as a job. The caller picks the route:
`/v1/render` holds the connection until the PDF is ready, `/v1/jobs` answers at once and the
caller fetches the PDF later. A job takes the same body as `/v1/render` and waits for its turn
with the other renders. When it is created, only the schemas are checked: a request that does not
match them gets 422 and creates no job. What `/v1/render` finds in the data and the blocks, such as
a data set with no content or `block-column-missing`, shows when the job runs: the job ends
`failed` with that problem. `/v1/validate` finds most of these before. It leaves diagrams and the
template to the render, though, and takes a render's turn and [time limit](#the-time-limit). A
report too large for that limit, the reason to send a job, cannot be checked there: read the
failed job's `problem` instead.

```bash
curl --fail-with-body --json @request.json http://127.0.0.1:8080/v1/jobs
curl --fail-with-body http://127.0.0.1:8080/v1/jobs/<id>
curl --fail-with-body http://127.0.0.1:8080/v1/jobs/<id>/result --output report.pdf
```

`POST /v1/jobs` answers 202 with `Location: /v1/jobs/<id>` and the job's status. Behind a proxy,
the path of [`server.publicUrl`](#where-it-listens) comes first in `Location`. The status names
the job's `state`: `queued`, `running`, then `succeeded`, `failed` or `cancelled`. While the job
waits or runs, the answer has `Retry-After` with the seconds to wait before asking again.

```json
{
  "id": "G7nqkK2v1wq0b8Qy4m3ZrA",
  "state": "succeeded",
  "createdAt": "2026-12-18T09:00:00.000Z",
  "startedAt": "2026-12-18T09:00:00.120Z",
  "finishedAt": "2026-12-18T09:02:41.500Z",
  "expiresAt": "2026-12-18T10:02:41.500Z",
  "result": { "bytes": 1843200 }
}
```

The job's id has two names. REST calls it `id`, in the job's status, its address
`/v1/jobs/<id>` and a webhook's `data`, as REST names the id of the resource an address points to.
The [MCP tools](mcp.md#the-tools) and the [log](operations.md#lines) call it `jobId`. They have
no address per job, so a bare `id` would not say which id it is, such as in the result of
`render_report` beside the PDF's `uri`, or on a line beside the `requestId`. A client that uses
both maps one name to the other.

A failed job has `problem` in place of `result`: the problem `/v1/render` would have answered
with ([answers](#answers)), without a `requestId`, as no request ran it. Its line in the
[log](operations.md#events) is the `job` event with the job's `jobId`. `GET /v1/jobs/<id>/result` answers with the PDF once the job
succeeded, and 409 before that. Fetching the PDF does not remove the job or keep it longer. Instead of asking
again and again, a caller can have the server tell it when the job is done, with a
[webhook](webhooks.md). `DELETE` cancels a job
that waits or runs and answers 204 at once; the job shows `cancelled` once its render has stopped,
shortly after. On a finished job it removes the job and its PDF.

The [jobs' settings](configuration.md#the-jobs-settings) set the rest:

- **Time.** A job renders within `jobs.timeoutMs`, 5 min by default; the wait for its turn does not
  count. `limits.jobTimeoutMs` stays the limit of `/v1/render`.
- **Time to live.** A finished job and its PDF are kept for `jobs.ttlMs`, 1 h by default, counted
  from its end; a [linked PDF](mcp.md#the-pdf) for at most an hour. After that, every route of the
  job answers 404.
- **Storage.** The PDFs, and the request of each job that waits, are files in `jobs.dir`, readable
  by the server's user only. A request's file is removed once its job starts to render or ends; the
  waiting requests take up to `jobs.maxQueued` times `limits.requestBytes`, beside the PDFs'
  `jobs.maxStoredBytes`. A job that names a [report on the server](../concepts/reports.md) also keeps
  its description, so add the size of your largest one, at most 16 MiB, to `limits.requestBytes`. The server creates the folder with mode 0700, and refuses to start on a
  folder that others may enter, since a listing would show the job ids. A `jobs.dir` belongs to one
  server: each removes the job files it finds there once it listens. Without `jobs.dir`, the server
  makes a new folder under the system's temporary folder at each start,
  `report-jobs-<host>-<process id>-<random>`, and removes it when it stops. A server that is killed
  leaves it behind, with its PDFs and the requests of the jobs that waited. The next server without
  `jobs.dir` on this host removes the folders of servers that no longer run when it starts.
  Containers that share a temporary folder need distinct host names. In a container, give
  `jobs.dir` a volume of its own ([the jobs' folder](../getting-started/container.md#the-jobs-folder)).
- **Limits.** `jobs.maxQueued` jobs may wait, the stored PDFs may take `jobs.maxStoredBytes`
  together, and one caller may hold `jobs.maxPerOwner` jobs, apart from the
  [linked PDFs](mcp.md#the-pdf) of its MCP calls. A finished job counts until it expires or is
  removed with `DELETE`. A download that runs then still gets the whole PDF, whose bytes count until
  it ends. A new job past one of them gets 429 `server-busy` with `Retry-After`,
  before its body is read. A new job whose body is still being read counts as a waiting job. The
  server reads as many job bodies at once as it renders and lets wait: its slots and
  `limits.concurrency.waitList` more. Past that, a new job gets 429 too.
  `jobs-store-full` means the jobs' storage took no more. A job fails with it when its PDF would
  pass `jobs.maxStoredBytes` or cannot be written to `jobs.dir`, such as on a full disk. A new job
  whose request cannot be written there is not created. The defaults and the measurement behind them are
  on [capacity](operations.md#capacity). A job takes its turn with the other renders, as its caller,
  but the wait list's own limits do not count it.

Jobs do not outlive the process. A stop or a restart cancels the jobs that wait or run, waits until
their renders have stopped, and removes every PDF; a caller that asks then gets 404 and sends the
request again. A render stops within moments, except while it reads the data or renders one block,
which it finishes first ([the time limit of a render](../concepts/index.md#the-time-limit-of-a-render)).

Only the caller that created a job sees it: to anyone else it answers 404, as a job that does not
exist. With sign-in, the caller is the static [token](tokens.md) it signed in with, by its `owner` or else
its name, or the issuer and subject of its [access token](tokens.md#openid-connect), and `jobs.maxPerOwner` counts
per caller. Without sign-in, the job's id is its only secret
([running without sign-in](#running-without-sign-in)).

## Uploaded reports

A server that takes [uploaded reports](../concepts/uploaded-reports.md) has these routes. Without [`storage.dir`](../concepts/uploads-setup.md#switch-it-on) or
without sign-in it has none of them but `GET /v1/reports`, and the answer to the others says so.

| Method and path | Scope | What it does |
| --- | --- | --- |
| `GET /v1/reports` | `render` or `reports:manage` | The [list](../concepts/reports.md#the-list). `?area=sales` gives those of one area |
| `POST /v1/reports?name=` | `reports:create` | Keeps a new report: 201 with its address in `Location`. `&shared=true` shares it at once |
| `GET /v1/reports/{name}` | `render` or `reports:manage` | The file as it was uploaded, byte for byte. The header `Report-Version` has its version |
| `PUT /v1/reports/{name}` | `reports:change` or `reports:manage` | Keeps a new version. `?basedOn=3` only if 3 is still the newest |
| `PATCH /v1/reports/{name}` | `reports:change` or `reports:manage` | Shares it with `{"shared": true}`, or makes it private with `{"shared": false}` |
| `DELETE /v1/reports/{name}` | `reports:delete` or `reports:manage` | Moves it to the trash: 204 |
| `GET /v1/reports/{name}/versions` | `render` or `reports:manage` | Its versions, the newest first, each with its number (`version`), time (`at`) and size (`bytes`). `restored` names the older version it brought back |
| `GET /v1/reports/{name}/versions/{version}` | `render` or `reports:manage` | The file of one version |
| `POST /v1/reports/{name}/versions/{version}/restore` | `reports:change` or `reports:manage` | Makes that version the newest, under a new number. Takes `?basedOn=` too |
| `GET /v1/trash/reports` | `reports:delete` or `reports:manage` | Your reports in the trash, each with the time it was deleted (`deletedAt`) and goes for good (`removedAt`). A manager also sees the names and owners of others' |
| `GET /v1/trash/reports/{name}` | `reports:delete` or `reports:manage` | The file of a report of your own there. It takes `render` or `reports:manage` too |
| `POST /v1/trash/reports/{name}/restore` | `reports:delete` or `reports:manage` | Brings it back |
| `DELETE /v1/trash/reports/{name}` | `reports:delete` or `reports:manage` | Removes it for good: 204 |

A scope opens the route. [Who may do what](../concepts/uploaded-reports.md#who-may-do-what) says for which reports.
A name with an area has its `/` in the path as it is, or as `%2F`.

- The body of an upload is the description as `application/json`, at most 16 MiB. As many are read at once as
  the server renders and lets wait, half of them one caller's. The next gets 429 with `Retry-After`.
- At most 16 lists, files and old versions to go back to are on their way at once. The next waits up to ten
  seconds for its turn, then it gets 429 with `Retry-After`. A fifth one of the same caller gets it at once.
- A change answers with the report's `name`, `version`, `updatedAt` and `shared`, and with `warnings` if there
  are any. Bringing back another person's private report gives only its `name`.

## The schemas

The server serves the [JSON Schemas](schemas.md) of what a caller sends, so a caller or a language
model finds them also where the public docs cannot be reached. Each file has the name the docs site
publishes it under: a caller who moves from `https://pagestone.dev/schemas/report-1.json` to the
server changes only the prefix, to `/v1/schemas/report-1.json`. A server that takes [uploads](#uploaded-reports)
serves the schema of a description too, `description-1.json`. The configuration file's schema is
the operator's, published on the docs site only. The list is at `/v1/schemas/`, with the slash;
`/v1/schemas` answers 404.

- **`$id`**: each file is the published one, with its top-level `$id` under the
  [branding](branding.md) setting `schemaBaseUrl`. The schemas refer to each other by file name, so
  they resolve below any base. For an `$id` that points to the server's own copy, set the base to
  the address callers reach it under, with the path of [`server.publicUrl`](#where-it-listens) and
  a closing `/`, such as `https://reports.example/v1/schemas/`. The `$id`s, the references between
  the schemas and the OpenAPI document's reference to them then resolve on the server, so a client
  generator needs no internet for them. Only `$schema` still names the JSON Schema 2020-12
  meta-schema, which validators carry built in.
- **Open**: the schemas need no token, even with sign-in. Like the OpenAPI document, they hold only
  the shape every installation shares, and editors fetch a schema by its `$id` without a token.
- **Caching**: each answer has an `ETag` and `Cache-Control: no-cache`, so a cache keeps it and asks
  again with `If-None-Match`, which answers 304 while it is current. A schema version can still gain
  optional fields, so a file is never immutable.
- **Validation** reads the copies Pagestone comes with and never fetches these
  ([network requests](../network-requests.md)).

## The docs

The container image holds these docs, built from the same commit as the image, and its server
serves them under `/docs/`: `http://127.0.0.1:8080/docs/`. A page has the path it has on the
[docs site](https://pagestone.dev/), such as `/docs/reference/rest-api/`, and the docs work without
a network.
An installation from npm has no docs to serve.

- **When**: the setting `docs.serve` ([configuration](configuration.md#the-docs-settings)) is
  `auto` by default, which serves the docs while the [branding](branding.md) keeps the name
  Pagestone. Once `branding.name` gives another name, they are off: the pages name Pagestone
  throughout, and an operator who removed the name gets no page that shows it again. `on` serves
  them anyway, `off` never. Where they are off, every path under `/docs` answers 404, and the OpenAPI document does not
  list them. The `started` line of the [log](operations.md#events) says `served`, `off`, or `none`
  where the installation has no docs.
- **Open**: the docs need no token, even with sign-in. Like the schemas, they hold nothing of the
  installation.
- **Links**: every docs link of the server and the command line, in errors, in the help and in the
  OpenAPI document, starts with the branding setting `docsUrl`. For links to the copy in the image,
  set it to the server's address and `/docs/`, such as `https://reports.example/docs/`.
- **Only the server's own origin**: every page carries a content security policy that lets it
  load nothing from another host. The pages' links to other sites, such as GitHub, stay links.
- **For agents**: `/docs/llms.txt` lists the pages, `/docs/llms-full.txt` holds them all in one
  file, and each page has its Markdown beside it, such as `/docs/reference/rest-api/index.md`. Their
  links are relative, so they also hold behind a proxy that serves the server under a path. The
  copy names no address as its home: its pages have no canonical link, and it has no sitemap.

## The OpenAPI document

`GET /v1/openapi.json` answers with an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0)
document of these routes, their bodies, every status they answer with and the headers of the
answers, `X-Request-Id` on each. With webhooks on, its `webhooks` section holds the
[message](webhooks.md#the-message) a job's webhook sends. Its title is the
[branding](branding.md) setting `name`.

With sign-in, the document names the token each route needs and the answers 401 and 403. Without
sign-in it has no security scheme, and a client generated from it sends no token. Generate a client
from a server with sign-in, such as a test server with one token.

The document refers to the request schema by its `$id`, below the branding setting
`schemaBaseUrl`; the server serves the schemas itself ([the schemas](#the-schemas)). The default base is the docs site, so a client generator or an
editor needs the internet to resolve the document. To resolve it offline, point the base to the
server's own copy as [the schemas](#the-schemas) say.
