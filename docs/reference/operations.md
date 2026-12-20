---
title: Operations and logs
description: Running the Pagestone REST server - how many renders it runs at once and how many wait, measured in containers, its log on standard error, the settings log.level, log.format and log.address, the fields and events of a line, request ids and trace ids, what is never logged, and how the fields map to the OpenTelemetry log data model.
---

# Operations and logs

The [REST server](rest-api.md) writes one line per event to standard error and keeps no log file.
Standard output stays free: the [command line](cli.md) writes its PDF there. What happens to the
lines is up to your container runtime or service manager: `docker logs`, `journald`, a log driver or
a cluster's log agent. To see whether the server is up and takes renders, ask `/healthz` and
`/readyz`, not the log ([routes](rest-api.md#routes)). There is no metrics endpoint: count events from the
lines below.

The format is pivotkit's ([its operations page](https://pivotkit.eize.dev/reference/operations/)), so one
collector reads both.

The print browser needs a host that allows user namespaces and seccomp for its sandbox
([the sandbox](../concepts/printing.md#the-sandbox),
[what a container's host needs](../getting-started/host.md)). Where the
host does not, the server stops right after it starts, with an `error` line whose `code` is
`browser-sandbox`; a host that cannot give them prints with the
[sandbox level](../concepts/printing.md#the-sandbox-level) `setuid`. The [problems page](problems.md#browser-sandbox) says what to do, and `pagestone explain browser-sandbox`
prints the same.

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

## Capacity { #capacity }

The server runs a few renders at once, in slots. A slot is one render: its template worker and its
browser page. A check of `/v1/validate` takes a slot and a place in the wait list too, without a
browser page, since it reads the data and draws the charts. The slots together must fit in the container's memory. Under Kubernetes with cgroup
v2, an out-of-memory kill may end the whole container and every render in it
(`memory.oom.group`), which is not checked yet.

| Setting | Default | What it does |
| --- | --- | --- |
| `limits.concurrency.slots` | 0 | Renders at the same time. 0 works it out at the start, below. |
| `limits.concurrency.waitList` | 4 | Requests that may wait for a slot. 0 lets none wait. |
| `limits.concurrency.waitPerCaller` | 2 | How many of those may come from one caller. Above `waitList`, `waitList` binds first. |

With `limits.concurrency.slots` at 0, the server reads the container's memory limit and CPUs from
its cgroup (v2, or v1 on older hosts). It counts 300 MiB for itself and takes as many slots as
fit, but no more than its CPUs. Without a memory limit it takes one slot. The `started` line names
the number as `slots`, and where it came from as `slotsFrom`: `setting`, `container` or `default`.

Each slot counts what one render may take: 450 MiB for a render at the print budget's defaults, or
the memory of pictures at `limits.budget.totalImageBytes`, whichever is more. The bytes of pictures
cost about 380 MiB at 8 MiB and about 30 MiB for each MiB past that, counted as 32
([image bytes](../concepts/limits.md#where-the-defaults-come-from)).

| `totalImageBytes` | Each slot | 1 GiB | 2 GiB | 4 GiB |
| --- | --- | --- | --- | --- |
| 8 MiB or less | 450 MiB | 1 | 3 | 8 |
| 16 MiB, the default | 636 MiB | 1 | 2 | 5 |
| 32 MiB | 1148 MiB | 1 | 1 | 3 |

Each count is at most the container's CPUs, and at least one, even where one slot does not fit. To run another number of renders at once, set
`limits.concurrency.slots` (`PAGESTONE_LIMITS_CONCURRENCY_SLOTS`): the server then takes that
number whatever the container holds, and the slots together must still fit its memory. The
setting stops at its [ceiling](configuration.md#ceilings) of 4, measured in 2 GiB; the number the
server works out at 0 is not held to it.

A caller is the name of the static [token](tokens.md) a request signed in with, the issuer and
subject of its [access token](tokens.md#openid-connect), or its address on a server without
sign-in. Behind a proxy without sign-in, every request comes from the proxy's address: raise
`limits.concurrency.waitPerCaller` to `limits.concurrency.waitList` there. The server does not
trust `X-Forwarded-For`, which any caller can set. Without sign-in, all jobs are one caller's
([running without sign-in](rest-api.md#running-without-sign-in)).

Callers take turns, so one script that sends many requests holds up no one else. A synchronous
request past the wait list, or one that could not finish within `limits.jobTimeoutMs`, gets 429
`server-busy` before its body is read, or right after it if the list filled meanwhile
([the time limit](rest-api.md#the-time-limit)). A
[job](rest-api.md#jobs) takes its turn in the same list, but only the jobs' own limits count it.

**What ten requests at once see**, with one slot:

- From ten callers, the first renders at once, four wait, and five get 429 at once with
  `Retry-After`. With two slots, six are served.
- From one caller, such as a script, the first renders and two wait: three are served. With two
  slots, four are.

Those refused learn at once when to come back, and none waits in a long line only to time out.
`Retry-After` estimates when the request's turn would come: the renders that start before it, in
rounds of one render per slot, each as long as the mean of the last 20 renders. That mean
includes jobs, and a render that hit the time limit counts as at least a mean one. For a caller
past its own share, the wait is that of a new request, an upper bound. A few large jobs raise the
mean, so for a while more synchronous requests are refused when all slots are busy.

### The measurement

The workflow [`capacity.yml`](https://github.com/eizedev/pagestone/blob/main/.github/workflows/capacity.yml)
measures the container image on GitHub's runners (ubuntu-24.04, cgroup v2), with the hardening of
the Compose file. It limits the container to 1 CPU and 1 GiB, then to 2 CPUs and 2 GiB. Each
scenario runs three times in a fresh container. The report is a table of 20,000 printed cells over
88 pages, at the print budget's defaults. All requests come from one address, so ten callers are
measured with `limits.concurrency.waitPerCaller` at 4. The last two rows come from a later run:
they send heatmaps of 10,000 cells instead, one as a render and 20 as a job, and ask `/healthz`
every 100 ms meanwhile. The memory with nothing to render was 221 MiB (1 CPU) and 240 MiB
(2 CPUs) in that run. The medians of each run:

| | 1 CPU, 1 GiB | 2 CPUs, 2 GiB |
| --- | --- | --- |
| Slots worked out | 1 | 2 |
| Memory with nothing to render | 209 MiB | 221 MiB |
| One render: time, memory peak | 1.2 s, 621 MiB | 1.1 s, 652 MiB |
| Ten renders at once from ten callers: served, refused, all done | 5, 5, 6.2 s | 6, 4, 4.5 s |
| Ten renders at once from one caller: served, refused, all done | 3, 7, 3.8 s | 4, 6, 3.0 s |
| Ten jobs at once: all done, memory peak | 12.4 s, 654 MiB | 8.0 s, 1094 MiB |
| One job five times as large, with the budget raised to 100,000 cells, past its ceiling | killed out of memory | 4.8 s, 1726 MiB |
| One heatmap of 10,000 cells: time, memory peak, slowest `/healthz` | 3.8 s, 463 MiB, 2.9 s | 2.0 s, 463 MiB, 1.3 s |
| 20 such heatmaps as a job, `chartValues` at 200,000: time, memory peak, slowest `/healthz` | killed out of memory | 29.8 s, 1525 MiB, 1.3 s |

A render adds about 420 MiB, so the 300 MiB for the server and the 450 MiB for a slot at the print
budget's defaults leave some room.
The PDF of the report takes 301 KiB. Nothing ran out of memory but the jobs past the budget's
defaults in 1 GiB. The kernel ended a process of their render and the job failed, but the server
went on and answered the job's status. A heatmap at the limit of one chart holds up the server while
it is drawn ([chart values](../concepts/limits.md#the-print-budget)).

The workflow also renders pictures at and past the image budgets; the limits page has those numbers
([image pixels and bytes](../concepts/limits.md#where-the-defaults-come-from)). Run the workflow by
hand, or add the label `capacity` to a pull request, to measure again. Run by hand with the set
`ceilings`, it grows each limit in steps past its default until the server breaks, in a few hours.
Its results set the [ceilings](configuration.md#ceilings).

### The defaults and their reasons

- **The slots** fit the measured memory: what one render takes, counted with room to spare, and
  larger when the image byte budget lets a render hold more pictures.
- **The wait list** stays short. A synchronous request that waits holds its body in memory, up to
  `limits.requestBytes`, and a caller past the list learns at once when to come back. A refused
  request is not read, but every request the server reads holds its body while it arrives. The
  render routes, `/v1/jobs` and `/mcp` each read at most the slots and `limits.concurrency.waitList`
  more bodies at once, so size memory for up to three times that many bodies of
  `limits.requestBytes`.
- **`jobs.timeoutMs`**, 5 min: memory bounds a report before time does. A report five times the
  budget's defaults renders in 5 s but needs about 1.5 GiB.
- **`jobs.maxQueued`**, 20, and **`jobs.maxPerOwner`**, 10: ten jobs at the budget's defaults
  finish in about 12 s on one CPU. A waiting job keeps its request in `jobs.dir`, not in the
  server's memory: up to 20 requests of `limits.requestBytes` on the disk.
- **`jobs.maxStoredBytes`**, 256 MiB: room for one PDF at the limit of the PDF check, and for
  hundreds at the budget's defaults. In a container, the PDFs and the waiting requests are kept
  in memory unless `jobs.dir` is a volume, as the Compose file sets it
  ([the jobs' folder](../getting-started/container.md#the-jobs-folder)).

A server whose print budget is raised by any other limit needs fewer slots than its memory
suggests: set `limits.concurrency.slots`.

## Lines { #lines }

Every line has these fields:

| Field | What it holds |
| --- | --- |
| `time` | When, in UTC (ISO 8601 with milliseconds) |
| `level` | `debug`, `info`, `warn` or `error` |
| `severity` | The level as an RFC 5424 number: `error` 3, `warn` 4, `info` 6, `debug` 7 |
| `event` | What happened ([events](#events)) |
| `msg` | A short sentence, such as `POST /v1/render: 422 request-invalid` or `started`. Its wording may change; query `event`, `outcome` and `code` |
| `message` | `msg` again, for collectors that read `message`: on the lines of the server itself: `started`, `ready`, `not_ready`, `stopped`, and each line the [events](#events) table lists as written at every `log.level` but `off`. Not on a request's, a job's or a webhook's. Text leaves it out |
| `service` | `pagestone-server`, also where the [branding](branding.md) replaces the name: a collector matches on it, as on the command `pagestone` |
| `version` | The package's version |

The line of a request adds:

| Field | What it holds |
| --- | --- |
| `requestId` | 11 random characters: the answer's `X-Request-Id` header and the `requestId` of its problem ([correlation](#correlation)) |
| `traceId` | 32 hex characters: the trace id of a valid W3C `traceparent` header, else a new one |
| `address` | The socket's peer, unless `log.address` is `off` |
| `route` | The route it reached, such as `POST /v1/render` or `GET /v1/jobs/{id}`. A request that reached none has no `route` |
| `token` | The name of the static [token](tokens.md) it signed in with, on a server with sign-in, also on a 403 and on the 401 of an expired one; never the token or its hash |
| `issuer`, `subject` | The issuer and the subject (`sub`) of the [access token](tokens.md#openid-connect) it signed in with, also on a 403; never the token. Some providers put an e-mail address in `sub`, which makes it personal data |
| `authReason` | Why a request got 401, such as `expired`, `audience` or `unknown_issuer`: one of a fixed list, never a value of the token. [Tokens](tokens.md#auth-reason) lists each with what to check |
| `jobId` | The [job](rest-api.md#jobs) the request created or reached, once it is the caller's: an id that names no job of the caller is not logged |
| `tool` | The [MCP tool](mcp.md#the-tools) a call to `/mcp` named |
| `status` | The HTTP status of the answer. A caller that went away before its answer ended has none |
| `outcome` | `ok` below 400, else `error`; also `error` for an MCP tool call that failed, which answers 200 |
| `code` | The [problem's code](rest-api.md#answers), on a failure, also of a failed tool call |
| `path` | Where in the request's body the problem is: its `path`, or for `request-invalid` the first error's. A field name of the [schemas](rest-api.md#the-schemas) stays, and a number stays where it counts the items of a list; anything else the caller chose, such as a token group's name, is `*`: `/tokens/tokens/*/$value` |
| `step` | For `job-timeout`: the step that ran out of time, as the problem's `step` |
| `warnings` | The codes of the report's [warnings](problems.md#how-warnings-arrive), each once, comma-separated: of a render, a check or a tool call that had any, also of one that failed on them |
| `reason` | Why a request reached no route: `not_found`, `method_not_allowed` or `bad_request`. Why it has no `status`: `gone`, the connection ended before the answer, by the caller or by a stop past its grace period; `broken`, the server broke its answer off |
| `error` | With `jobs-store-full`: the system's code, such as `ENOSPC` or `EACCES`, when `jobs.dir` did not take a new job's request or the [linked PDF](mcp.md#the-pdf) of a tool call; never a path |
| `ms` | The time from the request's first byte to its answer, in milliseconds |

The line of a request that went well is `info`; of a 4xx, `warn`; of a 5xx, `error`. A caller that
went away is `warn`, an answer the server broke off `error`. A text on a line is cut to 500
characters.

## Events { #events }

| `event` | When |
| --- | --- |
| `started` | The server listens: `url`, `logLevel`, `logFormat` (the format `auto` chose), `logAddress`. `auth` says how callers sign in: `none`, `tokens`, `oidc` or `tokens+oidc` ([tokens](tokens.md), [without sign-in](rest-api.md#running-without-sign-in)). Then `docs`: `served`, `off` or `none` ([the docs](rest-api.md#the-docs)), `webhooks`: `on` or `off` ([webhooks](webhooks.md)), `sandboxLevel`: `full` or `setuid` ([the sandbox level](../concepts/printing.md#the-sandbox-level)). `templates` names the operator's own templates, comma-separated, or says `none` ([your own templates](../concepts/templates.md#your-own-templates)). Then its [capacity](#capacity): `slots`, `slotsFrom` and `waitList`, and `echarts` and `mermaid`: the versions of the two libraries the package carries in `dist/vendor/`, which `npm ls` and `npm audit` do not see |
| `browser_install` | At the start, at `info`, at every `log.level` but `off`: the print browser is missing or outdated and the server installs it, as `browser.autoInstall` says (`build`, `folder`) ([the print browser](cli.md#the-print-browser)) |
| `browser_installed` | At `info`, at every `log.level` but `off`: the install finished (`build`, and `removed`: the older builds removed from Pagestone's own folder, comma-separated). The browser starts next. Renders that came during the install wait for it, within their time limit |
| `ready` | At `info`, so not at `log.level` `warn`: the browser started and passed its check: `/readyz` now answers ready; with issuers but no static token, once an issuer's keys are read too. `sandbox` names the layers of the browser's sandbox, such as `namespaces+seccomp`, or `setuid` on a kernel without user namespaces and seccomp-bpf; every value is listed in [which layers run](../concepts/printing.md#which-layers-run) |
| `sandbox_unknown` | After the `ready` line, at `warn`, at every `log.level` but `off`: at the sandbox level `full`, the layers of the browser's sandbox could not be read, so the level could not check them (`sandbox`, `sandboxLevel`) ([the sandbox level](../concepts/printing.md#the-sandbox-level)) |
| `setuid_without_sign_in` | At the start, at `warn`, at every `log.level` but `off`: the server runs at the sandbox level `setuid` without sign-in on loopback, where a proxy on the same machine is not detected (`host`). It comes at every such start, also where no proxy is in front ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `sandbox_reduced` | After the `ready` line, at `warn`, at every `log.level` but `off`: at the sandbox level `setuid`, the browser runs, or may run, without the seccomp-bpf filter, or its layers could not be read (`sandbox`, `sandboxLevel`) ([the sandbox level](../concepts/printing.md#the-sandbox-level)) |
| `not_ready` | At `info`: a stop began. `/readyz` now answers 503, and the server finishes the requests it has |
| `stopped` | The server stopped after the running requests ended (`ms`): after `SIGTERM` or `SIGINT`, or after an `error` line that says why it stops |
| `unread_variables` | At the start, at `warn`, at every `log.level` but `off`: the server was started with `PAGESTONE_` variables nothing reads (`variables`, their names, never their values). Its `msg` names the variable probably meant for each, such as `PAGESTONE_SERVER_PORT` for `PAGESTONE_PORT` ([checked before the start](configuration.md#checked-before-the-start)) |
| `no_sign_in` | At the start, at `warn`, at every `log.level` but `off`: the server has no sign-in and listens beyond loopback (`host`) ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `open_setuid` | At the start and every hour after it, at `warn`, at every `log.level` but `off`. The server has no sign-in, other machines may reach it (`host`, or its `server.publicUrl` or `server.allowedHosts`), and it runs at the sandbox level `setuid`, as `server.allowUnauthenticatedSetuid` allows ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `token_expired` | At the start, at `warn`: a configured token has expired (`token`, its name). It gets 401 until its entry is removed or renewed |
| `issuer_loaded` | At `info`: the keys of an [issuer](tokens.md#the-issuers-keys) are read for the first time (`issuer`, `keys`, their number) |
| `issuer_unavailable` | At `warn`, at every `log.level` but `off`: the keys of an issuer could not be read (`issuer`, `error`, which says why). Its tokens get 503 until a later read succeeds, every 30 seconds, or keep the keys read before |
| `request` | A request that reached a route |
| `job` | A [job](rest-api.md#jobs) finished: `jobId`, `state` (`succeeded`, `failed` or `cancelled`), `outcome` (`error` for a failed job), the problem's `code`, `path` and `step` on a failure, as a request's line has them, the `warnings`' codes, and `ms` from its creation to its end. When `jobs.dir` did not take its PDF, `error` holds the system's code, such as `ENOSPC` or `EACCES`. A failed job's line is `warn`, or `error` when its problem is a 5xx; the others are `info`. The request that created it has a line with the same `jobId`. A [linked PDF](mcp.md#the-pdf) writes none: its request's line has the `jobId` |
| `webhook` | An attempt to deliver a job's [webhook](webhooks.md#deliveries): `jobId`, `host`, `attempt`, `state` (`delivered`, `pending` when it will be tried again, or `failed`), `outcome`, the receiver's `status` where it answered, and `reason` and `code` where it did not deliver. `info` when delivered, `warn` otherwise. The line names the webhook's host and nothing else of its address |
| `connections_full` | At `warn`: the server holds [`server.maxConnections`](rest-api.md#connections) connections and closed new ones without an answer (`dropped`, how many since the last such line). The first comes at once, then at most one a minute while more are closed |
| `refused` | A request that reached no route: a target that is no path or holds a token in its address (`warn`), or, at `debug` only, a path or method nobody serves |
| `error` | The server does not start or stops, with `code` where the error has one, such as `settings-invalid`, `branding-invalid`, `branding-unreadable`, `browser-missing`, `browser-install`, `browser-launch` or `browser-sandbox`. Its `docs` field links the page of the fix where the browser did not start, or the host page where a server without sign-in at the sandbox level `setuid` does not start. A `browser-missing` line names the folder the server looked in and lists the ways to install the browser. Or an unexpected error of a request, also one that broke its answer off: its class as `error`, and its message as `detail` only at `debug` |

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

- the path and the query of a request's address: a line names the `route` from the server's own
  table. Its `path` field is a place in the request's body, with every name the caller chose as `*`
- a header's value, other than the trace id of `traceparent` and the host of a job's
  [webhook](webhooks.md)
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
