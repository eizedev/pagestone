---
title: Configuration
description: The operator's settings - the configuration file and its schema, the environment variables, which wins, the limits of a render, the REST server's settings, its log's and its tokens, with their defaults and allowed values, and how they are checked before a render or a start.
---

# Configuration

The settings are the operator's. A request cannot change them. They set the limits of a render:
the size of a request, the time of a render and the
[print budget](../concepts/limits.md#the-print-budget). They set the limits of each
[block](../concepts/limits.md#the-limits-of-each-block), [data set](../concepts/data.md#limits),
[text block](../concepts/text.md#limits), [diagram](../concepts/diagrams.md#limits) and
[chart](../concepts/charts.md#limits). Others say how the [REST server](rest-api.md) listens, what
it [logs](operations.md) and which [tokens](tokens.md) it signs callers in with. The
[branding](branding.md) replaces the name and links people see, and the
[locale](../concepts/locale.md) gives every report its language, numbers, dates and time zone where
the request sets none. `design.file` gives every report the operator's [design](#the-design).
`fonts.dir` adds the operator's own [fonts](#the-fonts),
`templates.dir` their [templates](#the-templates), and
`reports.dir` the [reports](#the-reports) a request can name.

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

**A relative path** in the configuration file counts from the file's folder, so the file works
whatever folder the server or the command starts in. A link to the file is not followed. So a
file that Kubernetes mounts from a ConfigMap through a link counts from the folder of the link.
In an environment variable, a relative path counts from the working folder. This holds for every
setting whose Allowed column on this page names a path, such as `templates.dir`. The length limit
of a path applies to the value as written. On Windows, a drive with no backslash after it, such as
`C:reports`, counts from that drive's working folder, as Windows reads it; write `C:\reports`, or
leave the drive out.

## The limits of a render

Every value is a whole number. A key that ends in `Bytes` or `bytes` counts bytes, one that ends
in `Ms` milliseconds. A budget limit of 0 forbids what it counts. The reason of each default is on the page
the last column links; the column before it says why the range stops at its
[ceiling](#ceilings).

Leave a block limit unset to keep a template's own value. The template `report-landscape` allows
18 columns of values in a pivot, and so does a landscape section of another built-in one; setting `limits.block.pivotValueColumns`, even to its default of
12, replaces that ([templates](../concepts/template-layout.md#writing-the-liquid)).

<!-- The table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Why the ceiling | Reason |
| --- | --- | --- | --- | --- | --- |
| `limits.requestBytes` | `PAGESTONE_LIMITS_REQUEST_BYTES` | 67,108,864 (64 MiB) | 1 to 268,435,456 (256 MiB) | a request of 256 MiB took 1205 MiB, and one of 512 MiB killed the server | [why](../concepts/limits.md#the-size-of-a-request) |
| `limits.jobTimeoutMs` | `PAGESTONE_LIMITS_JOB_TIMEOUT_MS` | 60,000 (60 s) | 1 to 600,000 (600 s) | the slowest render measured took 234 s, and 10 minutes leave room for it twice | [why](../concepts/index.md#the-time-limit-of-a-render) |
| `limits.browserStartMs` | `PAGESTONE_LIMITS_BROWSER_START_MS` | 30,000 (30 s) | 1 to 300,000 (300 s) | the browser started in 1.7 s, and a longer wait only delays the error | [why](../concepts/index.md#the-time-limit-of-a-render) |
| `limits.budget.printedCells` | `PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS` | 20,000 | 0 to 60,000 | 60,000 cells took 1405 MiB, and 100,000 killed Chromium in 1 of 3 runs | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalTextElements` | `PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_ELEMENTS` | 20,000 | 0 to 80,000 | 74,600 short lines took 1634 MiB, and 144,900 took 99 % of the memory | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalTextBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_BYTES` | 2,097,152 (2 MiB) | 0 to 8,388,608 (8 MiB) | 7.5 MiB of prose took 1364 MiB, and 15 MiB killed Chromium | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalOtherTextBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_OTHER_TEXT_BYTES` | 2,097,152 (2 MiB) | 0 to 8,388,608 (8 MiB) | the range stops at the most measured: a table of one column took about 1,360 MiB on a laptop, and more columns take more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.pages` | `PAGESTONE_LIMITS_BUDGET_PAGES` | 100 | 0 to 2,400 | 2,406 pages of short lines took 1634 MiB; cells, elements and bytes bound the memory more than pages | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.images` | `PAGESTONE_LIMITS_BUDGET_IMAGES` | 20 | 0 to 1,000 | 990 pictures took 860 MiB, and a section holds at most 1,000 blocks | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImagePixels` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS` | 50,000,000 | 0 to 100,000,000 | the most measured, 4 pictures of 25 million pixels, grew the memory by about 415 MiB | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImageBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_BYTES` | 16,777,216 (16 MiB) | 0 to 33,554,432 (32 MiB) | 32 MiB of pictures took 1120 MiB; more were not measured | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.diagrams` | `PAGESTONE_LIMITS_BUDGET_DIAGRAMS` | 20 | 0 to 200 | 200 diagrams took 1121 MiB and 72 s; more were not measured | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.charts` | `PAGESTONE_LIMITS_BUDGET_CHARTS` | 20 | 0 to 200 | 200 charts of 1,000 values took 1504 MiB; the values bound the memory, not the count | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.chartValues` | `PAGESTONE_LIMITS_BUDGET_CHART_VALUES` | 10,000 | 0 to 200,000 | 20 charts of 10,000 values each took 1723 MiB | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.drawingCost` | `PAGESTONE_LIMITS_BUDGET_DRAWING_COST` | 100,000 | 0 to 400,000 | 8 drawings of a cost of about 49,000 each took 1507 MiB, and 16 killed Chromium | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalSvgBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_SVG_BYTES` | 4,194,304 (4 MiB) | 0 to 10,485,760 (10 MiB) | 8 drawings of 10.5 MiB together took 1507 MiB, and 16 of 21 MiB killed Chromium | [why](../concepts/limits.md#the-print-budget) |
| `limits.block.tableRows` | `PAGESTONE_LIMITS_BLOCK_TABLE_ROWS` | 20,000 | 1 to 60,000 | the range stops at the ceiling of limits.budget.printedCells, since a table of one column prints a cell per row | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.outputBytes` | `PAGESTONE_LIMITS_BLOCK_OUTPUT_BYTES` | 33,554,432 (32 MiB) | 1 to 33,554,432 (32 MiB) | the largest block the other ceilings allow, a picture of 23 MiB, makes 30.7 MiB of HTML | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotValueColumns` | `PAGESTONE_LIMITS_BLOCK_PIVOT_VALUE_COLUMNS` | 12 | 1 to 100 | 100 columns cost what the same cells do, so the pivot's cells bound the memory | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotRows` | `PAGESTONE_LIMITS_BLOCK_PIVOT_ROWS` | 20,000 | 1 to 50,000 | the range stops at the ceiling of limits.block.pivotCells, since a pivot row prints at least one cell | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotCells` | `PAGESTONE_LIMITS_BLOCK_PIVOT_CELLS` | 20,000 | 1 to 50,000 | a pivot of 50,000 cells took 1238 MiB, and one of 100,000 took 95 % of the memory | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.imageBytes` | `PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES` | 10,485,760 (10 MiB) | 1 to 24,117,248 (23 MiB) | one picture of 23.8 MiB took 1241 MiB; its HTML, 4/3 of it, must fit limits.block.outputBytes | [why](../reference/blocks.md#image) |
| `limits.block.imagePixels` | `PAGESTONE_LIMITS_BLOCK_IMAGE_PIXELS` | 25,000,000 | 1 to 100,000,000 | one picture of 100 million pixels took 1590 MiB | [why](../reference/blocks.md#image) |
| `limits.block.svgBytes` | `PAGESTONE_LIMITS_BLOCK_SVG_BYTES` | 2,097,152 (2 MiB) | 1 to 8,388,608 (8 MiB) | a drawing of 7.9 MiB, mostly a style sheet, took 1258 MiB and held /healthz 3.3 s; one of 9.9 MiB held it 4.0 s | [why](../reference/blocks.md#svg-drawing) |
| `limits.data.bytes` | `PAGESTONE_LIMITS_DATA_BYTES` | 10,485,760 (10 MiB) | 1 to 134,217,728 (128 MiB) | 8 million cells as JSON, 111 MiB, took 986 MiB | [why](../concepts/data.md#limits) |
| `limits.data.rows` | `PAGESTONE_LIMITS_DATA_ROWS` | 100,000 | 1 to 1,000,000 | the range stops at the most rows a pivot reads | [why](../concepts/data.md#limits) |
| `limits.data.columns` | `PAGESTONE_LIMITS_DATA_COLUMNS` | 200 | 1 to 10,000 | a million cells in 10,000 columns took 327 MiB, what 40 columns take; more were not measured | [why](../concepts/data.md#limits) |
| `limits.data.cells` | `PAGESTONE_LIMITS_DATA_CELLS` | 1,000,000 | 1 to 8,000,000 | 8 million cells took 850 MiB and held /healthz 3.3 s; 12 million held it 4.8 s | [why](../concepts/data.md#limits) |
| `limits.data.totalBytes` | `PAGESTONE_LIMITS_DATA_TOTAL_BYTES` | 33,554,432 (32 MiB) | 1 to 134,217,728 (128 MiB) | the range stops at the ceiling of limits.data.bytes, since several data sets cost what one of their size does | [why](../concepts/data.md#limits) |
| `limits.data.totalCells` | `PAGESTONE_LIMITS_DATA_TOTAL_CELLS` | 2,000,000 | 1 to 8,000,000 | 4 data sets of 2 million cells took 897 MiB, about what one of 8 million takes | [why](../concepts/data.md#limits) |
| `limits.text.sourceBytes` | `PAGESTONE_LIMITS_TEXT_SOURCE_BYTES` | 262,144 | 1 to 4,194,304 (4 MiB) | a block of 4 MiB took 946 MiB and held /healthz 1.1 s, and one of 16 MiB killed Chromium | [why](../concepts/text.md#limits) |
| `limits.text.outputBytes` | `PAGESTONE_LIMITS_TEXT_OUTPUT_BYTES` | 1,048,576 (1 MiB) | 1 to 16,777,216 (16 MiB) | the range stops at four times the ceiling of limits.text.sourceBytes, as the defaults are | [why](../concepts/text.md#limits) |
| `limits.text.tableCells` | `PAGESTONE_LIMITS_TEXT_TABLE_CELLS` | 20,000 | 1 to 60,000 | the range stops at the ceiling of limits.budget.printedCells, which counts the cells of a text block's tables | [why](../concepts/text.md#limits) |
| `limits.text.nestingDepth` | `PAGESTONE_LIMITS_TEXT_NESTING_DEPTH` | 100 | 1 to 5,000 | 5,000 levels held /healthz 1.0 s, and 20,000 took 23 s and left it unanswered | [why](../concepts/text.md#limits) |
| `limits.diagram.sourceBytes` | `PAGESTONE_LIMITS_DIAGRAM_SOURCE_BYTES` | 51,200 | 1 to 65,536 | a flowchart of 2,000 edges, the ceiling of limits.diagram.edges, has 55 KiB of source with short labels; long labels were not measured | [why](../concepts/diagrams.md#limits) |
| `limits.diagram.edges` | `PAGESTONE_LIMITS_DIAGRAM_EDGES` | 500 | 1 to 2,000 | 2,000 edges held /healthz 2.1 s on 1 CPU, and 4,000 held it 3.8 s, too near the image's 5 s | [why](../concepts/diagrams.md#limits) |
| `limits.diagram.outputBytes` | `PAGESTONE_LIMITS_DIAGRAM_OUTPUT_BYTES` | 2,097,152 (2 MiB) | 1 to 8,388,608 (8 MiB) | the range stops at the ceiling of limits.block.svgBytes, since a diagram's SVG passes the same check as a drawing | [why](../concepts/diagrams.md#limits) |
| `limits.diagram.timeMs` | `PAGESTONE_LIMITS_DIAGRAM_TIME_MS` | 10,000 (10 s) | 1 to 30,000 (30 s) | a flowchart of 2,000 edges, the ceiling of limits.diagram.edges, took 4.0 s on 1 CPU; 30 s is room above that, not a measured end | [why](../concepts/diagrams.md#limits) |
| `limits.chart.labelLength` | `PAGESTONE_LIMITS_CHART_LABEL_LENGTH` | 200 | 1 to 4,000 | 1,000 labels of 4,000 characters held /healthz 1.1 s; longer were not measured | [why](../concepts/charts.md#limits) |
| `limits.chart.series` | `PAGESTONE_LIMITS_CHART_SERIES` | 24 | 1 to 1,000 | 1,000 series took 614 MiB and held /healthz 4.0 s on 1 CPU; more were not measured | [why](../concepts/charts.md#limits) |
| `limits.chart.categories` | `PAGESTONE_LIMITS_CHART_CATEGORIES` | 1,000 | 1 to 25,000 | the range stops at the ceiling of limits.chart.values, since each category or slice holds a value | [why](../concepts/charts.md#limits) |
| `limits.chart.values` | `PAGESTONE_LIMITS_CHART_VALUES` | 10,000 | 1 to 25,000 | a heatmap of 25,000 values held /healthz 4.3 s on 1 CPU, and one of 40,000 left it unanswered | [why](../concepts/charts.md#limits) |
| `limits.chart.outputBytes` | `PAGESTONE_LIMITS_CHART_OUTPUT_BYTES` | 4,194,304 (4 MiB) | 1 to 8,388,608 (8 MiB) | the range stops at the ceiling of limits.block.svgBytes, since a chart's SVG passes the same check as a drawing | [why](../concepts/charts.md#limits) |
| `limits.concurrency.slots` | `PAGESTONE_LIMITS_CONCURRENCY_SLOTS` | 0 | 0 to 4 | 4 slots took 1889 MiB, and 5 killed Chromium in 2 of 3 runs | [why](../reference/operations.md#capacity) |
| `limits.concurrency.waitList` | `PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST` | 4 | 0 to 16 | 18 requests of 64 MiB at once took 1709 MiB; in 1 GiB, 10 killed the server | [why](../reference/operations.md#capacity) |
| `limits.concurrency.waitPerCaller` | `PAGESTONE_LIMITS_CONCURRENCY_WAIT_PER_CALLER` | 2 | 1 to 16 | the range stops at the ceiling of limits.concurrency.waitList, which binds first | [why](../reference/operations.md#capacity) |

<!-- End of the written table. -->

### Ceilings

Each limit, and the time of a job, has a ceiling: the most it may be. Above it, the server does
not start and the command line does not render, and the problem names the ceiling and its reason.
A ceiling protects the server. In a container like the one measured, a report between the default
and the ceiling may be slow, but it still ends with a clear error such as `job-timeout` or
`report-too-large`.

Each ceiling was measured in a container of 2 CPUs and 2 GiB of memory. It is the largest step that
passed in all three runs, with the peak under 90 % of the memory and the health check answering
within its 5 s. The slots are the one exception: at their ceiling of 4 they took 92 % of the memory.
One diagram or chart can hold the server's thread so long that the health check on 1 CPU comes near
its 5 s or passes them. There the ceiling stops below that, and the table says so. A few ceilings
follow from another one, and say so in the table. The
[measurements](https://github.com/eizedev/pagestone/issues/237#issuecomment-7863869196) also give
the values that fit 1 GiB, which are lower for many limits. [Later
ones](https://github.com/eizedev/pagestone/issues/237#issuecomment-7871762662) cover the columns of
a data set, the nesting of a text block and the series, labels and values of a chart. The diagrams
were measured again with Mermaid 13 on 26 December 2026, 200 of them in one run only. The table above
holds the results that set their ceilings.
A ceiling whose reason says "more were not measured" is the largest step tried, not where the
server failed. A container with less memory needs
lower limits than the ceilings.

Each step stressed one limit alone, so the ceilings do not add up. Several limits near their
ceilings at once can take more memory than any step measured. The number of slots the server works
out by itself counts a render at the defaults, larger only for raised image bytes
([capacity](operations.md#capacity)). It can exceed the ceiling of `limits.concurrency.slots`. A
template's own block limits are not held to the ceilings.

If you need a higher ceiling and can say why, open a pull request with a measurement from the
capacity workflow's `ceilings` set. Ceilings that grow with the container's memory are
[#494](https://github.com/eizedev/pagestone/issues/494).

## The server's settings

How the REST server listens, how long it waits for a request and for a caller to take its answer,
and how many connections it holds.
Without sign-in, it refuses to start on an address beyond loopback unless
`server.allowUnauthenticated` is `true` ([running without sign-in](rest-api.md#running-without-sign-in)).
The examples are on the start page, so `server.startPage` set to `off` takes them away too.

<!-- The server's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `server.port` | `PAGESTONE_SERVER_PORT` | 8080 | 1 to 65535 | [why](../reference/rest-api.md#where-it-listens) |
| `server.host` | `PAGESTONE_SERVER_HOST` | `127.0.0.1` | an IP address or a host name | [why](../reference/rest-api.md#where-it-listens) |
| `server.allowUnauthenticated` | `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` | `false` | `true` or `false` | [why](../reference/rest-api.md#running-without-sign-in) |
| `server.allowUnauthenticatedSetuid` | `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED_SETUID` | `false` | `true` or `false` | [why](../reference/rest-api.md#running-without-sign-in) |
| `server.publicUrl` | `PAGESTONE_SERVER_PUBLIC_URL` | the Host a request names | an `http:` or `https:` address without a query | [why](../reference/rest-api.md#where-it-listens) |
| `server.allowedHosts` | `PAGESTONE_SERVER_ALLOWED_HOSTS` | none | host names, in a variable separated by commas | [why](../reference/rest-api.md#host-and-origin) |
| `server.startPage` | `PAGESTONE_SERVER_START_PAGE` | `on` | `on`, `off` | [why](../reference/mcp.md#the-start-page) |
| `server.examples` | `PAGESTONE_SERVER_EXAMPLES` | `on` | `on`, `off` | [why](../reference/mcp.md#examples-on-the-start-page) |
| `server.headersTimeoutMs` | `PAGESTONE_SERVER_HEADERS_TIMEOUT_MS` | 15000 | 1 or more | [why](../reference/rest-api.md#connections) |
| `server.requestTimeoutMs` | `PAGESTONE_SERVER_REQUEST_TIMEOUT_MS` | 120000 | 1 or more | [why](../reference/rest-api.md#connections) |
| `server.stallTimeoutMs` | `PAGESTONE_SERVER_STALL_TIMEOUT_MS` | 60000 | 1 or more | [why](../reference/rest-api.md#connections) |
| `server.maxConnections` | `PAGESTONE_SERVER_MAX_CONNECTIONS` | 1024 | 1 or more | [why](../reference/rest-api.md#connections) |

<!-- End of the written table. -->

## The jobs' settings

How long a [job](rest-api.md#jobs) may render, how long its PDF is kept and where, and how many
jobs the server holds at once.

<!-- The jobs' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Why the ceiling | Reason |
| --- | --- | --- | --- | --- | --- |
| `jobs.timeoutMs` | `PAGESTONE_JOBS_TIMEOUT_MS` | 300,000 (300 s) | 1 to 3,600,000 (3600 s) | the slowest render measured took 234 s, and a job's PDF is kept 1 hour by default | [why](../reference/rest-api.md#jobs) |
| `jobs.ttlMs` | `PAGESTONE_JOBS_TTL_MS` | 3,600,000 (3600 s) | 1 to 2,147,483,647 | the range stops at the longest timer Node.js keeps | [why](../reference/rest-api.md#jobs) |
| `jobs.dir` | `PAGESTONE_JOBS_DIR` | a new folder under the system's temporary folder at each start | the path of a folder | no ceiling | [why](../reference/rest-api.md#jobs) |
| `jobs.maxQueued` | `PAGESTONE_JOBS_MAX_QUEUED` | 20 | 1 or more | no ceiling | [why](../reference/rest-api.md#jobs) |
| `jobs.maxStoredBytes` | `PAGESTONE_JOBS_MAX_STORED_BYTES` | 268,435,456 (256 MiB) | 1 or more | no ceiling | [why](../reference/rest-api.md#jobs) |
| `jobs.maxPerOwner` | `PAGESTONE_JOBS_MAX_PER_OWNER` | 10 | 1 or more | no ceiling | [why](../reference/rest-api.md#jobs) |
| `jobs.maxLinkedPerOwner` | `PAGESTONE_JOBS_MAX_LINKED_PER_OWNER` | 5 | 1 or more | no ceiling | [why](../reference/mcp.md#the-pdf) |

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
serves them while the [branding](#the-branding) keeps the name Pagestone, and not once
`branding.name` gives another name than exactly `Pagestone`, since the pages name Pagestone
throughout. The
[REST API](rest-api.md#the-docs) describes the route.

<!-- The docs' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `docs.serve` | `PAGESTONE_DOCS_SERVE` | `auto` | `auto`, `on`, `off` | [why](../reference/rest-api.md#the-docs) |

<!-- End of the written table. -->

## The branding

The name, the links and the texts people see in place of Pagestone's: in the command line's help
and messages, in every PDF and in the REST and MCP servers. The [branding](branding.md#the-settings)
page says what each one changes and the rules of its values. `none` switches off the docs links,
the logo or the support line; in the file, `null` does too.

<!-- The branding's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `branding.name` | `PAGESTONE_BRANDING_NAME` | `Pagestone` | one line of at most 64 characters | [why](../reference/branding.md#the-settings) |
| `branding.docsUrl` | `PAGESTONE_BRANDING_DOCS_URL` | `https://pagestone.dev/`; none once `branding.name` is set to another name | an `http:` or `https:` address that ends with `/`, without a query, a fragment or a user; `none` for none | [why](../reference/branding.md#the-settings) |
| `branding.schemaBaseUrl` | `PAGESTONE_BRANDING_SCHEMA_BASE_URL` | `https://pagestone.dev/schemas/` | an `http:` or `https:` address that ends with `/`, without a query, a fragment or a user | [why](../reference/branding.md#the-settings) |
| `branding.logo` | `PAGESTONE_BRANDING_LOGO` | none | the path of a PNG, JPEG or SVG file; `none` for none | [why](../reference/branding.md#the-settings) |
| `branding.support` | `PAGESTONE_BRANDING_SUPPORT` | `Questions and bugs: https://github.com/eizedev/pagestone/issues`; none once `branding.name` is set to another name | one line of at most 200 characters; `none` for none | [why](../reference/branding.md#the-settings) |
| `branding.pdfProducer` | `PAGESTONE_BRANDING_PDF_PRODUCER` | the name | one line of at most 64 characters | [why](../reference/branding.md#the-settings) |
| `branding.webhookUserAgent` | `PAGESTONE_BRANDING_WEBHOOK_USER_AGENT` | the name, in ASCII | one line of at most 200 characters of visible ASCII | [why](../reference/branding.md#the-settings) |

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
| `webhooks.keyFiles` | `PAGESTONE_WEBHOOKS_KEY_FILES` | none | paths, in a variable separated as in `PATH` | [why](../reference/webhooks.md#settings) |
| `webhooks.allowedHosts` | `PAGESTONE_WEBHOOKS_ALLOWED_HOSTS` | none | host names, in a variable separated by commas | [why](../reference/webhooks.md#settings) |

<!-- End of the written table. -->

## The render's settings

`render.failOn` says from which level every render fails instead of printing: `critical`, the
default, prints with warnings; `warning` fails on any warning. A request's `failOn` and the
command line's `--fail-on` can only make it stricter. The [problems](problems.md#failing-on-warnings) page explains it.

`render.namesInProblems` lets a problem name the columns, the data set or the named value it is about, such as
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

## The locale

The operator's defaults for the language, the numbers, the dates and the time zone of every
report. Each aspect takes the request's own setting first, then these, then `en-US` and `UTC`
([resolution order](../concepts/locale.md#resolution-order)). A value is checked as a request's is:
a tag Node.js has no locale data for, or a time zone it does not know, is a problem.

<!-- The locale's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `locale.tag` | `PAGESTONE_LOCALE_TAG` | none | a BCP 47 language tag without an extension, such as `de-CH` | [why](../concepts/locale.md#resolution-order) |
| `locale.language` | `PAGESTONE_LOCALE_LANGUAGE` | none | a BCP 47 language tag without an extension, such as `de-CH` | [why](../concepts/locale.md#resolution-order) |
| `locale.numbers` | `PAGESTONE_LOCALE_NUMBERS` | none | a BCP 47 language tag without an extension, such as `de-CH` | [why](../concepts/locale.md#resolution-order) |
| `locale.dates` | `PAGESTONE_LOCALE_DATES` | none | a BCP 47 language tag without an extension, such as `de-CH` | [why](../concepts/locale.md#resolution-order) |
| `locale.timeZone` | `PAGESTONE_LOCALE_TIME_ZONE` | none | an IANA time zone, such as `Europe/Zurich`, or an offset, such as `+01:00` | [why](../concepts/locale.md#resolution-order) |

<!-- End of the written table. -->

## The design

`design.file` names the operator's design, a JSON file with design tokens. They print in every report
where it has none of its own ([the order of the designs](../concepts/design-tokens.md#the-order-of-the-designs)).
In the file it is `{ "design": { "file": "/srv/pagestone/design.json" } }`. A
[broken design](../concepts/design-tokens.md#the-operators-design) does not stop the server.

<!-- The design's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `design.file` | `PAGESTONE_DESIGN_FILE` | none | the path of a JSON file with design tokens; `none` for none | [why](../concepts/design-tokens.md#the-order-of-the-designs) |

<!-- End of the written table. -->

## The fonts

`fonts.dir` names the folder of the operator's own fonts, which the operator's design and a report's
may name ([your own fonts](../concepts/fonts.md#your-own-fonts)). In the file it is
`{ "fonts": { "dir": "/srv/pagestone/fonts" } }`. A font file that cannot be used does not stop the
server, and neither does a folder that is [missing or cannot be read](../concepts/fonts.md#a-folder-that-cannot-be-read).

<!-- The fonts' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `fonts.dir` | `PAGESTONE_FONTS_DIR` | none: only the bundled fonts | the path of a folder | [why](../concepts/fonts.md#your-own-fonts) |

<!-- End of the written table. -->

## The templates

`templates.dir` names the folder of the operator's own templates, which requests pick by name
beside the built-in ones. Each folder in it is one template: its `template.json` and its Liquid and
CSS files. In the file it is `{ "templates": { "dir": "/srv/pagestone/templates" } }`. The
[templates](../concepts/templates.md#your-own-templates) page says how to write one, and the
[templates reference](templates.md#your-own-templates) the rules and limits of the folder. A folder that
cannot be read when the server or a command starts is a problem like a wrong value; a [broken template](templates.md#a-broken-template) in it is not.

`templates.default` names the template of every request and report that names none
([the default template](templates.md#the-default-template)).

<!-- The templates' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `templates.dir` | `PAGESTONE_TEMPLATES_DIR` | none: only the built-in templates | the path of a folder | [why](../concepts/templates.md#your-own-templates) |
| `templates.default` | `PAGESTONE_TEMPLATES_DEFAULT` | `report` | the name of a template, at most 64 characters | [why](../reference/templates.md#the-default-template) |

<!-- End of the written table. -->

## The reports

`reports.dir` names the folder of the reports on the server, which requests name in place of a report
of their own. Each `.json` file in it, or in a folder in it, is one report. In the file it is
`{ "reports": { "dir": "/srv/pagestone/reports" } }`. The
[reports](../concepts/reports.md) page says how to write one, and has the
[rules and limits of the folder](../concepts/reports.md#the-folder).

The other settings are for the [reports people upload](../concepts/uploaded-reports.md), which the server keeps in
[`storage.dir`](#the-storage-folder).

<!-- The reports' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `reports.dir` | `PAGESTONE_REPORTS_DIR` | none: every request sends its whole report | the path of a folder | [why](../concepts/reports.md#the-folder) |
| `reports.uploads` | `PAGESTONE_REPORTS_UPLOADS` | `auto` | `auto`, `off` | [why](../concepts/uploads-setup.md#the-settings) |
| `reports.othersMayChange` | `PAGESTONE_REPORTS_OTHERS_MAY_CHANGE` | `false` | `true` or `false` | [why](../concepts/uploads-setup.md#the-settings) |
| `reports.keepVersions` | `PAGESTONE_REPORTS_KEEP_VERSIONS` | 20 | 1 to 1,000 | [why](../concepts/uploads-setup.md#the-settings) |
| `reports.trashDays` | `PAGESTONE_REPORTS_TRASH_DAYS` | 30 | 0 to 3,650 | [why](../concepts/uploads-setup.md#the-settings) |
| `reports.maxStoredBytes` | `PAGESTONE_REPORTS_MAX_STORED_BYTES` | 1,073,741,824 (1024 MiB) | 1 or more | [why](../concepts/uploads-setup.md#the-settings) |
| `reports.maxStored` | `PAGESTONE_REPORTS_MAX_STORED` | 10,000 | 1 or more | [why](../concepts/uploads-setup.md#the-settings) |

<!-- End of the written table. -->

## The folders

`folders.reloadMs` is the time from one look at the operator's files to the next: the folders of
`templates.dir`, `reports.dir` and `fonts.dir`, the design and the logo. A running server takes a change
over when two looks in a row see the same files, so after at most two of these times. `0` switches the looks off: a change then counts from the next start.
[Changing files while the server runs](../concepts/folders.md) says what happens to a broken file and an
empty folder.

<!-- The folders' table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `folders.reloadMs` | `PAGESTONE_FOLDERS_RELOAD_MS` | 10,000 (10 s) | 0 to 2,147,483,647 | [why](../concepts/folders.md#when-the-server-looks) |

<!-- End of the written table. -->

## The storage folder

`storage.dir` names a folder of the server's own, for what must outlive a restart. In it, `uploaded-reports` holds
the [uploaded reports](../concepts/uploads-setup.md#the-folder). `last-good`
holds the last good state of the operator's templates, reports, fonts, design and logo, so a file that is
broken [after a restart](../concepts/folders.md#after-a-restart) still prints as before. The server
creates the folder where it is missing, and only its own user may read what it writes. A command of the
command line does not use it.

<!-- The storage table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `storage.dir` | `PAGESTONE_STORAGE_DIR` | none: the server keeps nothing for its next start | the path of a folder | [why](../concepts/folders.md#after-a-restart) |

<!-- End of the written table. -->

## The print browser's settings

`browser.autoInstall` lets Pagestone install a missing print browser without asking: the command
line at its first render, the server at its start, before it reports ready. The command line's
`--auto-install` does the same for one command. Without it, nothing downloads unless someone says
yes in a terminal or runs `pagestone install-browser`
([the print browser](cli.md#the-print-browser)). The container image brings its browser and needs
neither.

`browser.sandbox` says how much of its sandbox the browser needs before it prints. `full`, the
default, needs user namespaces and the seccomp-bpf filter of system calls. `setuid` also prints with
the browser's `setuid` helper, without that filter, on a host whose kernel offers neither
([the sandbox level](../concepts/printing.md#the-sandbox-level)).

<!-- The print browser's table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `browser.autoInstall` | `PAGESTONE_BROWSER_AUTO_INSTALL` | `false` | `true` or `false` | [why](../reference/cli.md#the-print-browser) |
| `browser.sandbox` | `PAGESTONE_BROWSER_SANDBOX` | `full` | `full`, `setuid` | [why](../concepts/printing.md#the-sandbox-level) |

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
PAGESTONE_LIMITS_BUDGET_PAGES: "5000" is more than 2400, the ceiling of limits.budget.pages, measured in a container of 2 CPUs and 2 GiB: 2,406 pages of short lines took 1634 MiB; cells, elements and bytes bound the memory more than pages. A higher ceiling needs a new measurement; "Ceilings" in the configuration reference says how.
```

The command line reports the same problems as the error
[`settings-invalid`](cli.md#errors), with exit code 2.

No command checks a whole configuration without starting the server. Before a restart,
`pagestone install-browser --check` with the same `PAGESTONE_CONFIG` and variables reports the
problems of every setting, as above, and starts the print browser once. The server's own start
checks run only when it starts: sign-in and its issuers, the address it listens on,
the connections, the webhook keys and the folder of `jobs.dir`. Keep the previous file, so a server
that does not start can go back to it.

- A file that does not exist, cannot be read, or is not JSON is a problem too. So is a folder of
  `templates.dir` or `reports.dir` that cannot be read. One of `fonts.dir` is a problem for the command
  line only: a [server starts without it](../concepts/fonts.md#a-folder-that-cannot-be-read). A
  [broken template](templates.md#a-broken-template), [report](../concepts/reports.md#a-broken-report) or
  [font](../concepts/fonts.md#a-file-that-cannot-be-used) in it is not: the server starts without it.
  Neither is a broken [design](../concepts/design-tokens.md#the-operators-design) or
  [logo](branding.md#the-logo), nor a `templates.default` no template has: only what needs it fails.
- An empty variable, or one of only spaces, counts as not set. So does an empty `PAGESTONE_CONFIG`.
- A variable that starts with the prefix of a group of settings, such as `PAGESTONE_LIMITS_` or
  `PAGESTONE_BRANDING_`, but names no setting is a problem. So a typo after the prefix does not
  leave a setting at its default unnoticed. So is every variable that starts with
  `PAGESTONE_AUTH_`: the tokens are set only in the file.
- A problem quotes at most 40 characters of a wrong value and 80 of a name, without control
  characters. The problems of the branding, the locale and `server.publicUrl` quote nothing of the
  value.

Any other `PAGESTONE_` variable changes nothing, and neither does a variable written in another
case, such as `pagestone_server_port`: names are case-sensitive. The server still starts, and warns
of each in an [`unread_variables`](operations.md#events) line with the variable probably meant,
such as `PAGESTONE_SERVER_PORT` for `PAGESTONE_PORT`. The command line does not warn. The warning
leaves out:

- `PAGESTONE_CONFIG` and `PAGESTONE_CLI_NAME`, which Pagestone reads.
- `PAGESTONE_REPORTS` and `PAGESTONE_CONFIG_DIR`, which only the
  [Compose files](../getting-started/container.md) read from your shell.
- The variables Kubernetes sets for a Service named `pagestone`.

What the check lets through, the engine accepts, so a render never fails for a wrong setting.
