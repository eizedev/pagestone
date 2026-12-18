---
title: Operations and logs
description: Running the Pagestone REST server - its log on standard error, the settings log.level, log.format and log.address, the fields and events of a line, request ids and trace ids, what is never logged, and how the fields map to the OpenTelemetry log data model.
---

# Operations and logs

The [REST server](rest-api.md) writes one line per event to standard error and keeps no log file.
Standard output stays free: the [command line](cli.md) writes its PDF there. What happens to the
lines is up to your container runtime or service manager: `docker logs`, `journald`, a log driver or
a cluster's log agent. Whether the server is up and takes renders is for `/healthz` and `/readyz`,
not the log ([routes](rest-api.md#routes)). There is no metrics endpoint: count events from the
lines below.

The format is pivotkit's ([its operations page](https://pivotkit.eize.dev/reference/operations/)), so one
collector reads both.

## Settings { #settings }

The three settings are in the [configuration](configuration.md#the-logs-settings), each as a key of
the file and a `PAGESTONE_LOG_` variable:

```json
{ "log": { "level": "info", "format": "json", "address": "on" } }
```

- **`log.level`**: a line is written when its level reaches the setting.
    - `info`, the default, writes a line for every request but the health probes, and one for
      every finished [job](rest-api.md#jobs).
    - `warn` keeps every failure, failed jobs too, and drops the requests and jobs that went well. Where you only look at
      what went wrong, or pay for a log by its volume, run with `warn`.
    - `error` keeps only server errors (5xx) and unexpected errors.
    - `debug` adds a line for a path or method nobody serves, and the message of an unexpected
      error, which may quote a request. Use it to set a server up, not to leave it on.
    - `off` writes nothing at all.
    - The lines that say the server started, stopped or does not start are written at every level
      but `off`.
- **`log.format`**:
    - `json` writes one JSON object per line.
    - `text` writes `key=value` pairs (`logfmt`, in the style of Go's `slog`) for a person at a
      terminal. It leaves out `severity`, `service`, `traceId` and, but on the `started` line,
      `version`.
    - `auto`, the default, writes text when standard error is a terminal and JSON otherwise.
    - The [container image](../getting-started/container.md) sets `PAGESTONE_LOG_FORMAT=json`,
      because `docker run -t` gives the process a terminal.
- **`log.address`**: `on`, the default, puts the caller's address on every line of a request as
  `address`: the socket's peer, which behind a proxy is the proxy. An address is personal data;
  `off` leaves it out.

A setting that is wrong stops the start before there is a log
([checked before the start](configuration.md#checked-before-the-start)). Its problems follow
`PAGESTONE_LOG_FORMAT`, or `auto` where that is not set or wrong; the configuration file is not
read for it. As JSON, they are `error` lines with the code `settings-invalid`: a first line, then
one per problem. As text, they are plain lines.

## Lines { #lines }

Every line has these fields:

| Field | What it holds |
| --- | --- |
| `time` | When, in UTC (ISO 8601 with milliseconds) |
| `level` | `debug`, `info`, `warn` or `error` |
| `severity` | The level as an RFC 5424 number: `error` 3, `warn` 4, `info` 6, `debug` 7 |
| `event` | What happened ([events](#events)) |
| `msg` | A short sentence, such as `POST /v1/render: 422 request-invalid` or `started`. Its wording may change; query `event`, `outcome` and `code` |
| `message` | `msg` again, for collectors that read `message`: on the lines of the server itself (`info` and the start and stop `error` lines), not on a request's. Text leaves it out |
| `service` | `pagestone-server`, also where the [branding](branding.md) replaces the name: a collector matches on it, as on the command `pagestone` |
| `version` | The package's version |

The line of a request adds:

| Field | What it holds |
| --- | --- |
| `requestId` | 11 random characters: the answer's `X-Request-Id` header and the `requestId` of its problem ([correlation](#correlation)) |
| `traceId` | 32 hex characters: the trace id of a valid W3C `traceparent` header, else a new one |
| `address` | The socket's peer, unless `log.address` is `off` |
| `route` | The route it reached, such as `POST /v1/render` or `GET /v1/jobs/{id}`. A request that reached none has no `route` |
| `token` | The name of the static [token](tokens.md) it signed in with, on a server with sign-in, also on a 403; never the token or its hash |
| `issuer`, `subject` | The issuer and the subject (`sub`) of the [access token](tokens.md#openid-connect) it signed in with, also on a 403; never the token. Some providers put an e-mail address in `sub`, which makes it personal data |
| `jobId` | The [job](rest-api.md#jobs) the request created or reached, once it is the caller's: an id that names no job of the caller is not logged |
| `status` | The HTTP status of the answer. A caller that went away before its answer ended has none |
| `outcome` | `ok` below 400, else `error` |
| `code` | The [problem's code](rest-api.md#answers), on a failure |
| `reason` | Why a request reached no route: `not_found`, `method_not_allowed` or `bad_request`. Why it has no `status`: `gone`, the connection ended before the answer, by the caller or by a stop past its grace period; `broken`, the server broke its answer off |
| `ms` | The time from the request's first byte to its answer, in milliseconds |

The line of a request that went well is `info`; of a 4xx, `warn`; of a 5xx, `error`. A caller that
went away is `warn`, an answer the server broke off `error`. A text on a line is cut to 500
characters.

## Events { #events }

| `event` | When |
| --- | --- |
| `info` with `msg` `started` | The server listens: `url`, `logLevel`, `logFormat` (the format `auto` chose), `logAddress`, and `docs`: `served`, `off` or `none` ([the docs](rest-api.md#the-docs)) |
| `info` with `msg` `ready: ...` | The browser started and passed its check: `/readyz` now answers ready; with issuers but no static token, once an issuer's keys are read too |
| `info` with `msg` `not ready: ...` | A stop began: `/readyz` now answers 503, and the server finishes the requests it has |
| `info` with `msg` `stopped` | The server stopped after the running requests ended (`ms`): after `SIGTERM` or `SIGINT`, or after an `error` line that says why it stops |
| `token_expired` | At the start, at `warn`: a configured token has expired (`token`, its name). It gets 401 until its entry is removed or renewed |
| `issuer_loaded` | At `info`: the keys of an [issuer](tokens.md#the-issuers-keys) are read for the first time (`issuer`, `keys`, their number) |
| `issuer_unavailable` | At `warn`, at every `log.level` but `off`: the keys of an issuer could not be read (`issuer`, `error`, which says why). Its tokens get 503 until a later read succeeds, every 30 seconds, or keep the keys read before |
| `request` | A request that reached a route |
| `job` | A [job](rest-api.md#jobs) finished: `jobId`, `state` (`succeeded`, `failed` or `cancelled`), `outcome` (`error` for a failed job), the problem's `code` on a failure, and `ms` from its creation to its end. A failed job's line is `warn`, or `error` when its problem is a 5xx; the others are `info`. The request that created it has a line with the same `jobId` |
| `refused` | A request that reached no route: a target that is no path or holds a token in its address (`warn`), or, at `debug` only, a path or method nobody serves |
| `error` | The server does not start or stops, with `code` where the error has one, such as `settings-invalid`, `branding-invalid` or `launch`. Or an unexpected error of a request, also one that broke its answer off: its class as `error`, and its message as `detail` only at `debug` |

The health probes `/healthz` and `/readyz` write no line.

## Correlation { #correlation }

Every answer carries `X-Request-Id` with the request's own id, and every problem the same id as
`requestId`. A caller who quotes it finds the request's lines:

```bash
docker logs <container> 2>&1 | grep -F -- '<id>'
docker logs <container> 2>&1 | jq -cR 'fromjson? | objects | select(.requestId == "<id>")'
```

Keep the `--`: an id can start with `-`. An `X-Request-Id` the request came with is neither logged
nor used.

A proxy or service mesh with W3C trace context turned on sends `traceparent`. Its trace id becomes
`traceId`, so the lines join a trace in your tracing tool. A header that does not parse strictly
(version `00` with exactly four lower-case hex fields, or a later version) is ignored, and a new
trace id is made. A trace id is a hint to join lines, not proof of where a request came from.

## What is never logged { #privacy }

A line never holds what a caller sent:

- the path and the query of a request: a line names the `route` from the server's own table
- a header's value, other than the trace id of `traceparent`
- the body: the request, its data, its texts, its images and the names of its parts and files
- a value from the request, such as the one a problem's `detail` quotes

The one exception is `debug`: the message of an unexpected error may quote a request. The caller's
address is on a line unless `log.address` is `off`.

A line of a job holds its `jobId`. Until the server signs callers in, the id is all a caller needs
to fetch the job's PDF ([jobs](rest-api.md#jobs)), so whoever reads the log can fetch it too, until
the job expires. Give the log the same care as the PDFs.

## OpenTelemetry { #opentelemetry }

A collector that reads the JSON lines into the
[OpenTelemetry log data model](https://opentelemetry.io/docs/specs/otel/logs/data-model/) maps the
fields this way:

| Field | OpenTelemetry |
| --- | --- |
| `time` | `Timestamp` |
| `level` | `SeverityText` |
| `severity` | `SeverityNumber`, converted: `debug` 5, `info` 9, `warn` 13, `error` 17. The two scales run in opposite directions, so do not copy the number |
| `msg` | `Body` |
| `traceId` | `TraceId` |
| `service`, `version` | the resource attributes `service.name` and `service.version` |
| every other field | `Attributes`, under its own name |
