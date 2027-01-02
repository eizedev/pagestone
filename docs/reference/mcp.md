---
title: MCP tools
description: The Pagestone MCP server - over stdio from the command line, or over Streamable HTTP on the REST server; its tools, their results and errors, a check by hand without a client, the link to the PDF, sign-in from an MCP client, and the start page.
---

# MCP tools

The MCP server lets an AI client, such as a desktop assistant or an agent, check and render
reports. It takes the same [request](schemas.md) as the [command line](cli.md) and the
[REST API](rest-api.md), renders it with the same engine and the same
[configuration](configuration.md), and answers with the same error codes.

It runs two ways:

- **Over stdio**, as the command `pagestone mcp`, for a client that starts it as a program on the
  same machine. A PDF goes into a folder.
- **Over HTTP**, at `/mcp` of the [REST server](rest-api.md), for clients on other machines. It
  has the REST server's sign-in, limits and jobs.

Both speak the protocol revisions from 2024-11-05 to 2025-11-25, negotiated at the start, and
2026-07-28.

## Over stdio

`pagestone mcp --output <folder>` serves the tools on standard input and output until the client
closes standard input. The folder must exist; each PDF goes into a new file there, named
`report-<16 hex digits>.pdf`. `--config` names the [configuration](configuration.md) file, as for
`render`. It needs the [print browser](cli.md#the-print-browser): install it with
`pagestone install-browser`, or give `--auto-install` (or set `browser.autoInstall`), and it
installs the browser before it serves. That first start downloads more than 100 MB before the
client gets an answer, which may pass a client's start timeout: run `pagestone install-browser` once
instead. Without a global install, write `npx -y pagestone@0.6` in place of `pagestone`, here and
below. Without the browser, every render fails with `browser-missing` in the tool result.

A client starts it like this, here in the JSON of clients such as Claude Code; other clients name
the same command and arguments in their own format. `-y` keeps `npx` from asking on a terminal
the client does not show. The minor version after `pagestone@` takes that line's latest release,
with its fixes, and never a new minor version unless you change it;
[check the package](../getting-started/quick-start.md#verify) it installs. Settings go into `env` as
[`PAGESTONE_` variables](configuration.md). Give the folder as an absolute path and make it first,
here with `mkdir -p /home/me/reports`: without it the server stops at its start, and a client may
show only that it failed.

```json
{
  "mcpServers": {
    "reports": {
      "command": "npx",
      "args": ["-y", "pagestone@0.6", "mcp", "--output", "/home/me/reports"],
      "env": { "PAGESTONE_LIMITS_JOB_TIMEOUT_MS": "120000" }
    }
  }
}
```

### Check it by hand { #check }

The server answers JSON-RPC messages, one per line, so a shell can check it without an AI client.
This lists the tools:

```bash
mkdir -p reports
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | pagestone mcp --output ./reports
```

It prints one line with the tools `list_reports`, `list_templates`, `validate_report`, `render_report` and
`get_schema`. If the start
fails, the reason is on standard error, such as `--output is not a folder`. To print a PDF too, wrap
a request in a call, here [an example](../getting-started/examples.md) with `jq`:

```bash
pagestone example invoice
{
  jq -c '{jsonrpc: "2.0", id: 1, method: "tools/call",
    params: {name: "render_report", arguments: {request: .}}}' invoice.json
  sleep 20
} | pagestone mcp --output ./reports
```

The answer names the new PDF in `reports`, or the [error](#results-and-errors). `sleep` keeps the
input open while the render runs: the server ends with its input, and a render that still runs then
gives no answer and no PDF, with exit code 0. If the command prints nothing, raise the 20 seconds.

### What differs from HTTP

Over stdio there are no jobs: a render runs while the call waits, within
[`limits.jobTimeoutMs`](configuration.md), one at a time. The server's instructions say so, as a
call of a job tool gets only the protocol's error `Tool start_job not found`. A request names its
data inline, since the tools read no file.

## Over HTTP

The REST server serves the tools at `POST /mcp` (Streamable HTTP). A client needs its address, and
what the server's [sign-in](tokens.md) asks for:

- **[Static tokens](tokens.md#the-entries):** the token in the `Authorization` header, so the client must
  let you set that header.
- **[OpenID Connect issuers](tokens.md#openid-connect):** no header. The client
  [signs its user in](#signing-in-from-an-mcp-client) at the provider.

A server with both takes either. Here is a client with a static token, again in Claude Code's JSON;
leave out `headers` for the provider or a server without sign-in:

```json
{
  "mcpServers": {
    "reports": {
      "type": "http",
      "url": "https://reports.example.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

- **One message.** A request holds one JSON-RPC message, as the protocol says since its revision 2025-06-18. An
  array of them gets 400 with a JSON-RPC error, and none of them runs.
- **No sessions.** Each request gets a server of its own; `Mcp-Session-Id` and `Last-Event-ID`
  change nothing. A `GET` or `DELETE` answers 405 with `Allow: POST`. A browser that opens
  `/mcp` is sent to the [start page](#the-start-page).
- **Sign-in and limits.** A call needs a token with the scope `render`
  ([tokens](tokens.md)); where the server takes [uploaded reports](#uploaded-reports), any scope opens the
  endpoint, and the client sees the tools its token may use. Its renders take their turn in the same wait list as REST, count against
  the same [limits](rest-api.md#the-time-limit), and its jobs are the token's jobs on REST too.
- **The body** may have [`limits.requestBytes`](../concepts/limits.md#the-size-of-a-request) and
  64 KiB for the JSON-RPC envelope; a larger one gets 413 before it is read. A body nested deeper
  or with more values than a request in its envelope can hold gets 422 `request-invalid` before
  it is parsed ([schema limits](schemas.md#limits)). The endpoint holds
  as many requests at once as the server renders and lets wait, and one more; the next gets 429
  with `Retry-After`, unread.
- **Host and Origin** are checked as on every route ([Host and Origin](rest-api.md#host-and-origin)),
  so a web page cannot reach the tools, not even one whose name resolves to the server.
- **Cancelling.** A call whose client closes the connection stops its render, and its place comes
  free. So does `notifications/cancelled` for a call of the same caller from the same address.
  Without sessions, that names a caller only as well as its token does: clients that share a
  token can stop each other's calls. So can clients behind one proxy on a server
  [without sign-in](rest-api.md#running-without-sign-in). Give each user a token of their own. A second call with the id of one that runs is stopped only by its
  connection.

**`server.publicUrl` is needed** for any client that reaches the server by a name other than a
loopback name or the address it listens on: behind a proxy, and on a server that listens on all
addresses (`0.0.0.0`). Set it to the address clients reach, such as `https://reports.example.com`;
the links in the answers and the [resource](#signing-in-from-an-mcp-client) name it. A client that
uses yet another name, such as a service name on a Compose network, needs it in
`server.allowedHosts`. Without either, the endpoint answers with 403 `host-refused`
([Host and Origin](rest-api.md#host-and-origin)).

## The tools

| Tool | Over | What it does |
| --- | --- | --- |
| `validate_report` | both | Checks a render request as `POST /v1/validate` does: the schemas, then its data and its blocks, without printing. Diagrams, the template's own run and the pages are left to `render_report`, so a [wide table](../concepts/tables.md#wide-tables) can warn with another code there. `{ "valid": true }` with any [warnings](#warnings), or the errors. Over HTTP it takes its turn in the wait list. |
| `render_report` | both | Renders a request within `limits.jobTimeoutMs` and returns the [link to the PDF](#the-pdf). Over HTTP it counts as a [linked PDF](#the-pdf) of the caller from its start. |
| `list_reports` | both | The [reports on the server](../concepts/reports.md#the-list), each with the values and data it takes. A request gives the name of one as its `report`. Empty without any. |
| `list_templates` | both | The [templates](templates.md#the-list) a request may name, or extend with [a design of its own](../concepts/templates.md#a-look-for-one-print), each with a line on what it looks like. |
| `get_schema` | both | The JSON Schema of `document`: `request`, `report` or `tokens`, the design a request may send. With `document` `report` and a `block`, such as `table`, only the part of the report schema for that block type. |
| `start_job` | HTTP | Starts a request as a [job](rest-api.md#jobs), for a report too large for the time limit: the job's status, with its id in `jobId`. |
| `get_job` | HTTP | The status of the job `jobId`, with the link to its PDF once it succeeded. |
| `cancel_job` | HTTP | Cancels the job `jobId` if it waits or runs, or removes it once finished: `{ "jobId", "done": "cancelled" }` or `"removed"`. |

`validate_report`, `render_report` and `start_job` take the render request as their one argument,
`request`: the [request](schemas.md) the command line and REST take. The tools name a job
`jobId`: in the results of `start_job`, `get_job`, `cancel_job` and `render_report`, and as the
one argument of `get_job` and `cancel_job`. REST names the same id `id` ([why](rest-api.md#jobs)).
The tools that take a request describe it briefly; a model asks `get_schema` for what it needs.
Their names and schemas are public interface ([versioning](../versioning.md)). A client may keep
the list of tools for five minutes. A release that changes a tool's description or schema says so;
clients see it once their list expires or they reconnect.

### Uploaded reports

A server that takes [uploaded reports](../concepts/uploaded-reports.md) has more tools over HTTP. A client sees only those
its token may use, and the [same rules](../concepts/uploaded-reports.md#who-may-do-what) as on REST hold for each
report.

| Tool | Scope | What it does |
| --- | --- | --- |
| `get_report` | `render` or `reports:manage` | The report `name` with its version and the list of its versions; with `version`, an older one |
| `create_report` | `reports:create` | Keeps `report` under a new `name`, always private. `share_report` shares it |
| `update_report` | `reports:change` or `reports:manage` | Keeps a new version. `basedOn` is required here, so a model never overwrites a change it has not read |
| `share_report` | `reports:change` or `reports:manage` | Shares a report, or makes it private |
| `restore_report_version` | `reports:change` or `reports:manage` | Makes an older `version` the newest |
| `delete_report` | `reports:delete` or `reports:manage` | Moves a report to the trash |
| `list_deleted_reports` | `reports:delete` or `reports:manage` | What is in the trash, and until when |
| `restore_report` | `reports:delete` or `reports:manage` | Brings a report back |

- `list_reports` has the [fields of uploaded reports](../concepts/reports.md#the-list) and room for 48 KiB, as a model reads
  only so much at once: some 50 usual reports with all a request needs. Past that, your own reports and the operator's
  come first. Of the others you see less, down to the name with `mine`, and in a very full list some are left out. `note` says what is missing. With `name` it shows one report
  whole, with `area` those of an area. The list of deleted reports has the same room.
- `get_schema` also takes the `document` `description`, the schema of a report to upload.
- The descriptions tell the model to share, delete, replace or bring back a report only when its user asked for it. `update_report`,
  `share_report`, `restore_report_version`, `delete_report` and `restore_report` also have the hint `destructiveHint`, so a careful
  client asks you first. A model can still get this wrong: give an AI client a token with only the scopes it needs.
- No tool removes a report for good. That is on [REST](rest-api.md#uploaded-reports) only.
- `get_report` returns the report as JSON. The file byte for byte is on REST.

## Results and errors

A result carries its JSON twice: as `structuredContent`, and as text for clients that show only
text.

A request that fails is a tool result with `isError`, so the model reads why: its
`structuredContent` is the [problem](rest-api.md#answers) REST would answer with, its code,
`detail` and the fields of that code, such as `errors` for `request-invalid`. Over HTTP the problem
has the same `type`, `title` and `status` as on REST, and a full wait list (`server-busy`) has
`retryAfterSeconds`, the seconds to wait before trying again. A render past the time limit fails
with `job-timeout`, with the `step` that ran out of time. Its hint names `limits.jobTimeoutMs`;
a render over HTTP also points to `start_job`.

Arguments that do not match a tool's input schema fail the same way, with `request-invalid`. Each
error's `path` points into the arguments, such as `/jobId`, where the errors of a request point
into the request; its `schemaPath` names the tool.

Only a request the protocol itself refuses is a JSON-RPC error: a tool the server does not offer
gets `-32602` (invalid params), over HTTP in an answer with status 200. So does a job tool on a
connection without jobs, such as over stdio.

A client built on the TypeScript SDK of MCP gives up on a call after 60 seconds by default, the
default of `limits.jobTimeoutMs` too: for a large report, `start_job` is the safer way.

### Warnings

A report can print and still mislead: a chart that skips axis labels, a pie of percentages that do
not add up to 100. Then the text of `render_report`, `validate_report` and `get_job` starts with
the warnings, before the JSON and the link:

```text
Printed with 1 warning. Check them and tell the user before using the PDF:
- chart-labels-skipped at /report/sections/0/blocks/1/category: The axis has no room for all 365 labels: one in every 4 prints. Show fewer categories, such as weeks instead of days, or a line chart instead of bars.
```

`structuredContent.warnings` holds the same list, each with `code`, `message`, `path`, `hint` and
`docs`, as the [problems](problems.md) page describes. The result is no error: `isError` stays
`false`, unless the render fails on its warnings ([failing on warnings](problems.md#failing-on-warnings)),
which ends it with `render-warnings`. The tools' descriptions tell the model that a warning means
the PDF may mislead, and that it fixes the request or tells the user.

No result repeats a value of the request: the errors name places and rules, as the
[schemas page](schemas.md#errors) describes. Data is never read as instructions.

## The PDF

`render_report`, and `get_job` for a job that succeeded, return the PDF's address `uri`, a
file name `name`, its size `bytes` and, over HTTP, `expiresAt`. `render_report` returns them at the
top of its result, `get_job` in its `result`, beside the job's status. For a client of the
2025-06-18 revision or later, the result also holds a `resource_link`, which the client shows or
opens for the user.

- **Over stdio** the address is a `file://` address of the file in the output folder. The file
  stays.
- **Over HTTP** the PDF is kept as a finished job of the caller, and the address is
  `/v1/downloads/<key>`: a key of its own, so the user's browser opens it without the token. A key
  is valid for an hour, never past its job's end, and stops at once when the job is removed. Each answer makes a new key and a job keeps its newest three; the
  server keeps only their hashes, in memory, so a restart ends them, and logs none. Treat the link
  like the PDF: whoever has it can open it until it expires.

A `render_report` over HTTP keeps its PDF as a finished [job](rest-api.md#jobs) that exists only for
its link: a linked PDF. It counts from the render's start until it expires an hour after the render,
with its link, or sooner with a shorter `jobs.ttlMs`, or is removed. A caller may hold
`jobs.maxLinkedPerOwner` linked PDFs, 5 by default, apart from the `jobs.maxPerOwner` jobs it
starts; the stored PDFs of both count against `jobs.maxStoredBytes`. Past either limit, the render
is refused with `server-busy` before it starts. It does not wait in the job list, so the list's
length does not refuse it. Its result names the job in `jobId`. `cancel_job` removes the job and its
link, so a model calls it only once the user has the PDF.

## Signing in from an MCP client

With [OpenID Connect issuers](tokens.md#openid-connect), the MCP endpoint is an OAuth protected
resource (RFC 9728): `<base>/mcp`, where the base is `server.publicUrl`. Its metadata at
`/.well-known/oauth-protected-resource/mcp` names the first issuer as the authorisation server,
and every 401 and 403 points at it in `WWW-Authenticate` (`resource_metadata`). A client finds
there where to sign in, and asks the issuer for a token for the resource.
The metadata names no scopes: the server maps a claim of the token to its scopes
([the entries](tokens.md#openid-connect)).

The issuer must know the client. A provider with dynamic client registration lets the client
register itself. With any other, Claude Code stops with "does not support dynamic client
registration" until you, as the operator, do this once:

1. Register a public client, one without a secret, at the provider.
2. Pick a free port and allow the redirect address `http://localhost:<port>/callback`.
3. If the provider puts the client ID, not the server's resource, into the token's `aud`, add it to
   the issuer's `audience` ([the entries](tokens.md#openid-connect)) and restart the server.
   Otherwise the server answers 401.
4. Find the provider's scopes that put the claim the server maps into the token: `openid profile` for
   `groups` in Authentik.
5. Give the client ID, the port and these scopes to the people who use the server.

They add all three to the server's entry, in
[Claude Code's `oauth` object](https://code.claude.com/docs/en/mcp#use-pre-configured-oauth-credentials):

```json
{
  "mcpServers": {
    "reports": {
      "type": "http",
      "url": "https://reports.example.com/mcp",
      "oauth": { "clientId": "pagestone", "callbackPort": 8090, "scopes": "openid profile" }
    }
  }
}
```

If a person signs in but gets 403 `insufficient-scope`, their token holds no value the server maps to
the scope that the answer names in `scope`. That is a scope of Pagestone, so do not add it to the
entry's `scopes`. Either the person is not in a group that gives it, or the entry's `scopes` lack the
provider's scope that carries the claim. Correct that, then sign in again.

A token whose `aud` names the resource signs in on REST too. So with `server.publicUrl` set, an
issuer whose tokens name it needs no `audience` of its own.

## The start page

`GET /` shows a small page: what the service is, [examples](#examples-on-the-start-page) to try, and
the address of its MCP endpoint with a client's configuration for the server's [way of signing in](#over-http). A server with issuers and
static tokens shows both, the one without a token first. With issuers, it tells the visitor to ask you
for the client ID, the port and the provider's scopes where the client needs them, and links the
[setup](#signing-in-from-an-mcp-client), unless `branding.docsUrl` is `none`.

The page links to the [OpenAPI document](rest-api.md#the-openapi-document). Where the server serves
the [docs](rest-api.md#the-docs), it links to them and names the address of their `llms.txt` for an
assistant. It shows the name the [branding](branding.md) sets and no version, runs no script, and
its content security policy allows nothing but its own style.
`server.startPage` set to `off` makes `/` answer 404, and a browser that opens `/mcp` then gets
405.

### Examples on the start page

On a server without sign-in, the page starts with the
[examples](../getting-started/examples.md) that come with Pagestone. A click on one prints it on this
server and shows the PDF. Beside it is its request, with its data inside, and for the first one the
page shows the two commands that print a changed copy.

- **Nothing to choose but the example.** `/examples/<name>.pdf` and `/examples/<name>.json` take no
  data, no settings and no other name.
- **In the operator's look.** An example prints with the look of the operator's default template and the
  operator's fonts, as every report does, so it shows what callers will get.
- **One render each.** An example takes its turn and keeps to the limits like every render. The
  server then keeps its PDF, so further clicks print nothing, until it takes over a change of the
  operator's files or stops. When a print fails, the
  server gives the same answer for a minute, or until it is started again, and then tries again.
- **Not for other websites.** A browser says when another site caused a request (`Sec-Fetch-Site`),
  and the server refuses it with 403 `origin-refused`, as it does what a browser fetches ahead of a
  click (`Sec-Purpose`). Browsers say so only over `https` and to loopback. Over plain `http` to
  another machine, another site can cause those renders, but it cannot read the answer.

`server.examples` set to `off` takes the examples away and leaves the page. Both addresses then answer 404, as
they do with sign-in and with `server.startPage` set to `off`.
