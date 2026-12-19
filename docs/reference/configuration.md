---
title: Configuration
description: The operator's settings - the configuration file and its schema, the environment variables, which wins, the limits of a render, the REST server's settings, its log's and its tokens, with their defaults and allowed values, and how they are checked before a render or a start.
---

# Configuration

The settings are the operator's. A request cannot change them. They are the limits of a render
(the size of a request, the time of a render, the
[print budget](../concepts/limits.md#the-print-budget) and the
[limits of each block](../concepts/limits.md#the-limits-of-each-block)), how the
[REST server](rest-api.md) listens and what it [logs](operations.md). They also hold the
[tokens](tokens.md) the server signs callers in with. Further settings are tracked in
[#237](https://github.com/eizedev/pagestone/issues/237).

The [command line](cli.md), the REST server and the [MCP server](mcp.md) over standard input
read the same configuration, so the same request gives the same PDF on every interface. The
command line ignores the server's settings and those of its log, but checks them like every other.

## Where the settings come from

Each setting comes from the first of these that sets it:

1. its environment variable
2. the configuration file
3. its default

So a variable changes one setting for one container without a change to the file.

**The configuration file** is JSON. `--config <file>` names it, or else the variable
`PAGESTONE_CONFIG`; without either, there is none. Each part of a key is an object of its own:

```json
{
  "$schema": "https://pagestone.dev/schemas/config-1.json",
  "limits": {
    "jobTimeoutMs": 60000,
    "budget": { "pages": 200 }
  },
  "server": { "port": 8080 }
}
```

The schema [`config-1.json`](https://pagestone.dev/schemas/config-1.json) holds every setting with
its default and its allowed values, so an editor completes and checks the file as you write it.
Pagestone ignores `$schema`. The file is at most 1 MiB of UTF-8 text.

**Each environment variable** is made from its key: `PAGESTONE_`, then the key in capitals with an
underscore between its words and parts. So `limits.budget.totalImagePixels` is
`PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS`.

## The limits of a render

Every value is a whole number. A key that ends in `Bytes` counts bytes, one that ends in `Ms`
milliseconds. A budget limit of 0 forbids what it counts. The reason of each default is on the page
the last column links.

No ceiling is measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)). Until one
is, a setting allows every whole number the engine accepts, up to the largest a number holds
exactly, so a value far above the default may run the server out of memory. A measured ceiling
will be the point past which the engine would fail rather than slow down; below it, a render may
be slow but is meant to end with a clear error.

Leave a block limit unset to keep a template's own value. The template `report-landscape` allows
18 columns of values in a pivot; setting `limits.block.pivotValueColumns`, even to its default of
12, replaces that ([templates](../concepts/templates.md#writing-a-template)).

<!-- The table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Ceiling | Reason |
| --- | --- | --- | --- | --- | --- |
| `limits.requestBytes` | `PAGESTONE_LIMITS_REQUEST_BYTES` | 67,108,864 (64 MiB) | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-size-of-a-request) |
| `limits.jobTimeoutMs` | `PAGESTONE_LIMITS_JOB_TIMEOUT_MS` | 60,000 (60 s) | 1 to 2,147,483,647 | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)); the range stops at the longest timer Node.js keeps | [why](../concepts/index.md#the-time-limit-of-a-render) |
| `limits.browserStartMs` | `PAGESTONE_LIMITS_BROWSER_START_MS` | 30,000 (30 s) | 1 to 2,147,483,647 | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)); the range stops at the longest timer Node.js keeps | [why](../concepts/index.md#the-time-limit-of-a-render) |
| `limits.budget.printedCells` | `PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS` | 20,000 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalTextElements` | `PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_ELEMENTS` | 20,000 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalTextBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_BYTES` | 2,097,152 (2 MiB) | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.pages` | `PAGESTONE_LIMITS_BUDGET_PAGES` | 100 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.images` | `PAGESTONE_LIMITS_BUDGET_IMAGES` | 20 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImagePixels` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS` | 50,000,000 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImageBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_BYTES` | 16,777,216 (16 MiB) | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.diagrams` | `PAGESTONE_LIMITS_BUDGET_DIAGRAMS` | 20 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.charts` | `PAGESTONE_LIMITS_BUDGET_CHARTS` | 20 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.chartValues` | `PAGESTONE_LIMITS_BUDGET_CHART_VALUES` | 10,000 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.drawingCost` | `PAGESTONE_LIMITS_BUDGET_DRAWING_COST` | 100,000 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalSvgBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_SVG_BYTES` | 4,194,304 (4 MiB) | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-print-budget) |
| `limits.block.tableRows` | `PAGESTONE_LIMITS_BLOCK_TABLE_ROWS` | 20,000 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.outputBytes` | `PAGESTONE_LIMITS_BLOCK_OUTPUT_BYTES` | 33,554,432 (32 MiB) | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotValueColumns` | `PAGESTONE_LIMITS_BLOCK_PIVOT_VALUE_COLUMNS` | 12 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotRows` | `PAGESTONE_LIMITS_BLOCK_PIVOT_ROWS` | 20,000 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotCells` | `PAGESTONE_LIMITS_BLOCK_PIVOT_CELLS` | 20,000 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.imageBytes` | `PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES` | 10,485,760 (10 MiB) | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/blocks.md#image) |
| `limits.block.imagePixels` | `PAGESTONE_LIMITS_BLOCK_IMAGE_PIXELS` | 25,000,000 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/blocks.md#image) |
| `limits.block.svgBytes` | `PAGESTONE_LIMITS_BLOCK_SVG_BYTES` | 2,097,152 (2 MiB) | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/blocks.md#svg-drawing) |
| `limits.concurrency.slots` | `PAGESTONE_LIMITS_CONCURRENCY_SLOTS` | 0 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/operations.md#capacity) |
| `limits.concurrency.waitList` | `PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST` | 4 | 0 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/operations.md#capacity) |
| `limits.concurrency.waitPerCaller` | `PAGESTONE_LIMITS_CONCURRENCY_WAIT_PER_CALLER` | 2 | 1 or more | not measured yet ([#237](https://github.com/eizedev/pagestone/issues/237)) | [why](../reference/operations.md#capacity) |

<!-- End of the written table. -->

## The server's settings

How the REST server listens, how long it waits for a request and how many connections it holds.
Without sign-in, it refuses to start on an address beyond loopback unless
`server.allowUnauthenticated` is `true` ([running without sign-in](rest-api.md#running-without-sign-in)).

<!-- The server's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `server.port` | `PAGESTONE_SERVER_PORT` | 8080 | 1 to 65535 | [why](../reference/rest-api.md#where-it-listens) |
| `server.host` | `PAGESTONE_SERVER_HOST` | `127.0.0.1` | an IP address or a host name | [why](../reference/rest-api.md#where-it-listens) |
| `server.allowUnauthenticated` | `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` | `false` | `true` or `false` | [why](../reference/rest-api.md#running-without-sign-in) |
| `server.publicUrl` | `PAGESTONE_SERVER_PUBLIC_URL` | the Host a request names | an `http:` or `https:` address without a query | [why](../reference/rest-api.md#where-it-listens) |
| `server.allowedHosts` | `PAGESTONE_SERVER_ALLOWED_HOSTS` | none | host names, in a variable separated by commas | [why](../reference/rest-api.md#host-and-origin) |
| `server.startPage` | `PAGESTONE_SERVER_START_PAGE` | `on` | `on`, `off` | [why](../reference/mcp.md#the-start-page) |
| `server.headersTimeoutMs` | `PAGESTONE_SERVER_HEADERS_TIMEOUT_MS` | 15000 | 1 or more | [why](../reference/rest-api.md#connections) |
| `server.requestTimeoutMs` | `PAGESTONE_SERVER_REQUEST_TIMEOUT_MS` | 120000 | 1 or more | [why](../reference/rest-api.md#connections) |
| `server.maxConnections` | `PAGESTONE_SERVER_MAX_CONNECTIONS` | 1024 | 1 or more | [why](../reference/rest-api.md#connections) |

<!-- End of the written table. -->

## The jobs' settings

How long a [job](rest-api.md#jobs) may render, how long its PDF is kept and where, and how many
jobs the server holds at once.

<!-- The jobs' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `jobs.timeoutMs` | `PAGESTONE_JOBS_TIMEOUT_MS` | 300,000 (300 s) | 1 to 2,147,483,647 | [why](../reference/rest-api.md#jobs) |
| `jobs.ttlMs` | `PAGESTONE_JOBS_TTL_MS` | 3,600,000 (3600 s) | 1 to 2,147,483,647 | [why](../reference/rest-api.md#jobs) |
| `jobs.dir` | `PAGESTONE_JOBS_DIR` | a new folder under the system's temporary folder | the absolute path of a folder | [why](../reference/rest-api.md#jobs) |
| `jobs.maxQueued` | `PAGESTONE_JOBS_MAX_QUEUED` | 20 | 1 or more | [why](../reference/rest-api.md#jobs) |
| `jobs.maxStoredBytes` | `PAGESTONE_JOBS_MAX_STORED_BYTES` | 268,435,456 (256 MiB) | 1 or more | [why](../reference/rest-api.md#jobs) |
| `jobs.maxPerOwner` | `PAGESTONE_JOBS_MAX_PER_OWNER` | 10 | 1 or more | [why](../reference/rest-api.md#jobs) |
| `jobs.maxLinkedPerOwner` | `PAGESTONE_JOBS_MAX_LINKED_PER_OWNER` | 5 | 1 or more | [why](../reference/mcp.md#the-pdf) |

<!-- End of the written table. -->

## The log's settings

What the REST server writes to standard error, and in which format. The lines, their fields and
what the settings do are on [operations and logs](operations.md).

<!-- The log's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `log.level` | `PAGESTONE_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `off` | [why](../reference/operations.md#settings) |
| `log.format` | `PAGESTONE_LOG_FORMAT` | `auto` | `auto`, `text`, `json` | [why](../reference/operations.md#settings) |
| `log.address` | `PAGESTONE_LOG_ADDRESS` | `on` | `on`, `off` | [why](../reference/operations.md#settings) |

<!-- End of the written table. -->

## The docs' settings

Whether the REST server serves the docs that come with the container image under `/docs/`. `auto`
serves them while the [branding](branding.md) keeps the name Pagestone, and not once
`branding.name` is set, since the pages name Pagestone throughout. The
[REST API](rest-api.md#the-docs) describes the route.

<!-- The docs' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `docs.serve` | `PAGESTONE_DOCS_SERVE` | `auto` | `auto`, `on`, `off` | [why](../reference/rest-api.md#the-docs) |

<!-- End of the written table. -->

## The webhooks' settings

Whether a caller may give a [job](rest-api.md#jobs) a webhook, the keys that sign it, and the hosts
it may reach. Webhooks are off by default. With `webhooks.enabled` on and no key in
`webhooks.keyFiles`, the server does not start. Without sign-in beyond loopback, it also needs
a host in `webhooks.allowedHosts`. The [webhooks](webhooks.md#settings) page explains
each setting, and `server.publicUrl` above.

<!-- The webhooks' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `webhooks.enabled` | `PAGESTONE_WEBHOOKS_ENABLED` | `false` | `true` or `false` | [why](../reference/webhooks.md#settings) |
| `webhooks.keyFiles` | `PAGESTONE_WEBHOOKS_KEY_FILES` | none | absolute paths, in a variable separated as in `PATH` | [why](../reference/webhooks.md#settings) |
| `webhooks.allowedHosts` | `PAGESTONE_WEBHOOKS_ALLOWED_HOSTS` | none | host names, in a variable separated by commas | [why](../reference/webhooks.md#settings) |

<!-- End of the written table. -->

## The render's settings

`render.failOn` says from which level every render fails instead of printing: `critical`, the
default, prints with warnings; `warning` fails on any warning. A request's `failOn` and the
command line's `--fail-on` can only make it stricter. The [problems](problems.md#failing-on-warnings) page explains it.

`render.namesInProblems` lets a problem name the columns and the data set it is about, such as
`Column "Umsatz", data set "sales".` at the end of its message. It adds names only, never a value of the
data. With it on, the names reach every answer, a job's status, and the command line's standard
error and every log that keeps it. The server's own log lines hold no problem's message, so they
stay free of names. Leave the setting off when the names of your columns and data sets are
customer data that answers, job statuses and command line logs may not hold
([names in problems](problems.md#names-in-problems)).

<!-- The render's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `render.failOn` | `PAGESTONE_RENDER_FAIL_ON` | `critical` | `critical`, `warning` | [why](../reference/problems.md#failing-on-warnings) |
| `render.namesInProblems` | `PAGESTONE_RENDER_NAMES_IN_PROBLEMS` | `false` | `true` or `false` | [why](../reference/problems.md#names-in-problems) |

<!-- End of the written table. -->

## The print browser's settings

`browser.autoInstall` lets Pagestone install a missing print browser without asking: the command
line at its first render, the server at its start, before it reports ready. The command line's
`--auto-install` does the same for one command. Without it, nothing downloads unless someone says
yes in a terminal or runs `pagestone install-browser`
([the print browser](cli.md#the-print-browser)). The container image brings its browser and needs
neither.

<!-- The print browser's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `browser.autoInstall` | `PAGESTONE_BROWSER_AUTO_INSTALL` | `false` | `true` or `false` | [why](../reference/cli.md#the-print-browser) |

<!-- End of the written table. -->

## The server's sign-in

`auth.tokens` is the list of static tokens the REST server signs callers in with, and
`auth.issuers` the list of OpenID Connect issuers whose access tokens it takes. Neither has a
variable or a default: they are set only in the configuration file, and without both the server
has no sign-in. Their entries: [tokens](tokens.md#the-entries) and
[issuers](tokens.md#openid-connect). `auth.allowInsecureIssuers`, also only in the file, allows a
[test issuer](tokens.md#a-test-issuer) on plain `http`; it is `false` by default.

## Checked before the start

Every setting is checked before a render and before the server starts, the server's settings by
the command line too. When one is wrong, nothing renders: every problem is reported at once, each
with where the value was set (the variable, or the file and the key in it) and what is allowed.
The server does not start: it writes the problems to standard error and exits with code 2. On a
terminal, or with `PAGESTONE_LOG_FORMAT=text`, they read as below; elsewhere they are JSON lines,
as its [log](operations.md#settings) writes them.

```text
The server does not start: 2 settings are wrong.
config.json, limits.budget.page: There is no such setting. Did you mean pages?
PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number of at least 0.
```

The command line reports the same problems as the error
[`settings-invalid`](cli.md#errors), with exit code 2.

- A file that does not exist, cannot be read, or is not JSON is a problem too.
- An empty variable, or one of only spaces, counts as not set. So does an empty `PAGESTONE_CONFIG`.
- A variable that starts with `PAGESTONE_LIMITS_`, `PAGESTONE_SERVER_`, `PAGESTONE_JOBS_` or
  `PAGESTONE_LOG_` but names no setting is a problem, so a typo after the prefix does not leave a
  setting at its default unnoticed. So is every variable that starts with `PAGESTONE_AUTH_`: the
  tokens are set only in the file. Other `PAGESTONE_` variables are not checked here.
- A problem quotes at most 40 characters of a wrong value and 80 of a name, without control
  characters.

What the check lets through, the engine accepts, so a render never fails for a wrong setting.
