---
title: Operations and logs
description: Running the Pagestone REST server - how many renders it runs at once and how many wait, measured in containers, what each limit of a render costs in memory and time, its log on standard error, the settings log.level, log.format and log.address, the fields and events of a line, request ids and trace ids, what is never logged, and how the fields map to the OpenTelemetry log data model.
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
    - `warn` keeps every failure, failed jobs and MCP tool calls too, and drops the requests and
      jobs that went well. A JSON-RPC error of the MCP protocol, such as an unknown tool, is no
      failed call and is dropped too ([lines](#lines)). Where you only look at what
      went wrong, or pay for a log by its volume, run with `warn`.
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
  `off` leaves it out. It is on by default because on a server without sign-in that callers
  reach directly, the address is the only trace of who rendered what. An operator who must not
  keep addresses sets `log.address` to `off`, or `PAGESTONE_LOG_ADDRESS=off`.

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
(`memory.oom.group`), which Pagestone does not check.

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
the memory of pictures at `limits.budget.totalImageBytes`, whichever is more. Pictures of
up to 8 MiB count as 380 MiB, and each MiB past that as 32 MiB
([image bytes](#the-print-budget)).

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

A caller is the `owner` of the static [token](tokens.md) a request signed in with, or else its name,
the issuer and subject of its [access token](tokens.md#openid-connect), or its address on a server without
sign-in. Behind a proxy without sign-in, every request comes from the proxy's address: raise
`limits.concurrency.waitPerCaller` to `limits.concurrency.waitList` there. The server does not
trust `X-Forwarded-For`, which any caller can set. Without sign-in, all jobs are one caller's
([running without sign-in](rest-api.md#running-without-sign-in)).

Callers take turns, so one script that sends many requests holds up no one else. A synchronous
request gets 429 `server-busy` before its body is read when the wait list is full, when the render
routes hold all the bodies they may, or when it could not finish within `limits.jobTimeoutMs`. When
the list fills while its body arrives, the 429 comes right after it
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
measured with `limits.concurrency.waitPerCaller` at 4. The rows of heatmaps send charts of 10,000
cells instead. Every scenario asks `/healthz` every 100 ms meanwhile. The figures are the medians of
[the run of 22 December 2026](https://github.com/eizedev/pagestone/actions/runs/50939719842):

| | 1 CPU, 1 GiB | 2 CPUs, 2 GiB |
| --- | --- | --- |
| Slots worked out | 1 | 2 |
| Memory with nothing to render | 212 MiB | 226 MiB |
| One render: time, memory peak | 1.0 s, 472 MiB | 1.0 s, 487 MiB |
| Ten renders at once from ten callers: served, refused, all done | 5, 5, 5.3 s | 6, 4, 4.1 s |
| Ten renders at once from one caller: served, refused, all done | 3, 7, 3.0 s | 4, 6, 2.7 s |
| Ten jobs at once: served, refused, all done, memory peak | 5, 5, 5.5 s, 489 MiB | 6, 4, 4.3 s, 770 MiB |
| One job five times as large, with the budget raised to 100,000 cells, past its ceiling | killed out of memory | 4.5 s, 1238 MiB |
| One heatmap of 10,000 cells: time, memory peak, slowest `/healthz` | 2.3 s, 454 MiB, 1.8 s | 1.7 s, 445 MiB, 1.1 s |
| 20 such heatmaps as a job, `chartValues` at 200,000: time, memory peak, slowest `/healthz` | killed out of memory, in one run with the server | 27.0 s, 1723 MiB, 1.2 s |

A render adds about 260 MiB, so the 300 MiB for the server and the 450 MiB for a slot at the print
budget's defaults leave room.
The PDF of the report takes 342 KiB. The refused jobs arrived while the server read as many job
bodies as it may at once ([limits of the jobs](rest-api.md#jobs)); each got 429 with `Retry-After`.
A heatmap at the limit of one chart holds up the server while it is drawn ([charts](#charts)).

Nothing ran out of memory but the jobs past the budget's defaults in 1 GiB. There the kernel may end
a process of the render or the server itself. With a
[second run](https://github.com/eizedev/pagestone/actions/runs/50941326121), the 20 heatmaps and the
32 MiB of pictures ran 30 times there. In 28 of them only the job failed, and the server went on and
answered its status. In the other two the server ended too, and every job with it. It comes back only
where the container has a restart policy. The [Compose file](../getting-started/container.md) sets
`restart: unless-stopped`; a plain `docker run` sets none.

The workflow also renders pictures at and past the image budgets
([image pixels and bytes](#the-print-budget)). Run the workflow by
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
  `limits.requestBytes`. `/mcp` takes one more, whose call learns that the server is busy. The
  bound is shared by all callers: one caller whose bodies arrive slowly can hold it until
  `server.requestTimeoutMs` ends each of them. On `/mcp`, so can one who is slow to read large answers.
- **`jobs.timeoutMs`**, 5 min: memory bounds a report before time does. A report five times the
  budget's defaults renders in 5 s but needs about 1.2 GiB.
- **`jobs.maxQueued`**, 20, and **`jobs.maxPerOwner`**, 10: a job at the budget's defaults
  takes about 1.1 s on one CPU, so 20 waiting ones take under half a minute. A waiting job keeps its
  request in `jobs.dir`, not in the server's memory: up to 20 requests of `limits.requestBytes` on the
  disk, each with the description of the report it names ([storage](rest-api.md#jobs)).
- **`jobs.maxStoredBytes`**, 256 MiB: room for one PDF at the limit of the PDF check, and for
  hundreds at the budget's defaults. In a container, the PDFs and the waiting requests are kept
  in memory unless `jobs.dir` is a volume, as the Compose file sets it
  ([the jobs' folder](../getting-started/container.md#the-jobs-folder)).

A server whose print budget is raised by any other limit needs fewer slots than its memory
suggests: set `limits.concurrency.slots`.

## What the limits cost { #limit-costs }

What each limit of a render costs the server in memory and time, as measured. The pages of the
limits say what each one counts: [the print budget](../concepts/limits.md#the-print-budget),
[data sets](../concepts/data.md#limits), [text blocks](../concepts/text.md#limits) and
[charts](../concepts/charts.md#limits).

### The print budget

The defaults come from a measurement in a container: Linux with cgroup v2 and Docker, on arm64, with
Node.js 24. It took the peak memory the container's cgroup recorded. Every number is approximate,
and your server's numbers differ. The default of 20 images was not measured, only its
[ceiling](configuration.md#ceilings). What diagrams and the defaults of image pixels and bytes cost
was measured later, on GitHub's runners, and the elements of text on a laptop (below).

| Measured | About |
| --- | --- |
| a container with nothing to print | 300 MiB |
| each printed cell, in Chromium's renderer | 21 KB |
| each printed page, in Chromium's renderer | 4.3 MiB |
| 20 charts | 50 to 90 MiB |
| 20 Mermaid diagrams | 155 to 195 MiB |

The target is one job in a slot of 512 MiB, on top of what the container takes with nothing to
print:

- At 25,000 cells and 120 pages, the renderer took about 585 MiB, more than the slot. Estimated from
  the measurements, 20,000 cells and 100 pages take it about 450 MiB.
- At 25,000 cells, a table of five columns laid out 132 pages, and one of ten columns 120. So at
  the cell limit, a table of five columns would print about 106 pages, and fails on the page limit
  first. The two limits measure much the same memory, seen two ways, so their costs do not add up.
- A table of 20,000 rows of one column, within the cell limit, laid out 527 pages before the page
  limit refused it. Counted from its rows, it fills at least 486, and fails before Chromium.
- When a job ran out of memory under plain Docker, only Chromium's renderer was ended. Kubernetes
  may behave differently ([#33](https://github.com/eizedev/pagestone/issues/33)).

For an image, the count alone does not bound the memory. Chromium decodes each image to four bytes
per pixel, which the pixel budget bounds. The [capacity
measurement](#capacity) renders two kinds of PNG pictures, each scenario
in a fresh container. Pictures of 25 million pixels each are at the limit of one image. Pictures of
noise of about 2 MiB each do not compress and have few pixels, so mainly their bytes cost memory.
The table gives the medians of [the same run](#the-measurement): how much the
container's memory grew, and the time. After one small render it held 212 MiB with 1 CPU and 226 MiB with 2 CPUs:

| Pictures | 1 CPU, 1 GiB: growth, time | 2 CPUs, 2 GiB: growth, time |
| --- | --- | --- |
| 1 of 25 million pixels | about 360 MiB, 0.5 s | about 365 MiB, 0.5 s |
| 2 of 25 million pixels, the default of 50 million | about 380 MiB, 1.1 s | about 380 MiB, 1.0 s |
| 4 of 25 million pixels, the budget raised, as a job | about 410 MiB, 2.1 s | about 415 MiB, 2.0 s |
| 4 of 2 MiB, 8 MiB in all | about 380 MiB, 2.2 s | about 340 MiB, 1.8 s |
| 8 of 2 MiB, the default of 16 MiB | about 655 MiB, 4.1 s | about 655 MiB, 3.7 s |
| 16 of 2 MiB, the budget raised, as a job | killed out of memory in each run, in one with the server | about 1120 MiB, 8.0 s |

So the pixels cost little past the first picture, as if Chromium did not keep the decoded pictures:
the default of 50 million pixels stays within the slot, and so do 100 million. The bytes cost about
30 to 40 MiB of memory for each MiB past 8 MiB, so the server counts each slot with the memory of the
pictures this setting allows ([capacity](#capacity)). At the default of 16 MiB a render takes about
655 MiB, a little more than the 636 MiB its slot counts. The 300 MiB counted for the server, more than
it holds, cover the difference. At 32 MiB in 1 GiB, the kernel ended the render in every run and the
server in one of three ([the measurement](#the-measurement)). The document also carries the SVG
drawings: up to the 4 MiB of `totalSvgBytes`, plus the font subsets the check embeds, about 80 to
210 KB per drawing, and up to 14 MiB for the
copies of the [operator's fonts](../concepts/fonts.md#diagrams-and-drawings) in all drawings together. The limits are
not added up.

For text, the pages bound printing but not laying out: Chromium lays out the whole document before
it knows the pages. A measurement on the same laptop took the peak of all Chromium processes, at
about 280 MiB before. Each text block is Markdown of 250 KiB source, just under its limit, unless
the row says otherwise:

| Text blocks | Elements | HTML | Peak of all Chromium processes |
| --- | --- | --- | --- |
| 1 of 3,840 short paragraphs, 60 KiB source | 3,840 | 0.08 MiB | about 350 MiB |
| 1 of short paragraphs | 16,000 | 0.34 MiB | about 550 MiB |
| 4 of short paragraphs | 64,000 | 1.4 MiB | about 1,230 MiB |
| 16 of short paragraphs | 256,000 | 5.4 MiB | about 3,710 MiB |
| 4 of long paragraphs | about 670 | 0.97 MiB | about 390 MiB |
| 16 of long paragraphs | about 2,700 | 3.9 MiB | about 580 MiB |
| 64 of long paragraphs | about 10,750 | 15.6 MiB | about 1,390 MiB |
| 64 of a single paragraph each | 64 | 15.6 MiB | about 1,340 MiB |

Each of these failed on the page limit, but only after the layout. In the default template, even the
block of 3,840 short paragraphs printed more than 100 pages. Paragraphs with links or bold words
have more elements per page, so the default of 20,000 elements leaves room for 100 pages of such
text. Plain short paragraphs reach the page limit first, which still fails after the layout, but at
a cost the element limit bounds. Estimated from the row of 16,000 elements, 20,000 grow Chromium
by about 330 MiB over what it takes before.

Long paragraphs cost far less per byte than short ones. Chromium still grew by about 70 to 100 MiB
per MiB of their HTML, more per byte in small reports, and blocks of a single paragraph each pass
the element limit at any size. At the default of 100 pages, such prose holds less than 1 MiB of
HTML: the four blocks of 0.97 MiB already failed on the page limit. So the default of 2 MiB leaves
room for twice that and grows Chromium by about 150 to 170 MiB, between the rows of four and 16
blocks. An operator who raises the pages may need to raise the text bytes too. The limits are not
added up: a report near several of them at once may take more than the slot, and has not been
measured. A container has not confirmed these numbers.

For text outside text blocks, tables of 1 to 10 columns were printed on another laptop, with nothing
else in the report. The table gives the peak of all Chromium processes, at about 180 MiB before,
in resident memory, which counts what the processes share more than once:

| Text | 1 column, 1 row | 5 columns, 4,000 rows | 10 columns, 2,000 rows |
| --- | --- | --- | --- |
| 1 MiB | about 400 MiB | about 750 MiB | about 950 MiB |
| 2 MiB | about 570 MiB | about 1,010 MiB | about 1,470 MiB |
| 4 MiB | about 820 MiB | about 1,600 MiB | about 2,790 MiB |
| 8 MiB | about 1,360 MiB | not measured | about 2,950 MiB |

The narrower the columns, the more lines the same text takes, and the more memory. Each of these
failed on the page limit, but only after the layout. Filled with one table of one column, 100 pages
held at most 0.47 MiB of text in the default design. With a body size of 5 pt
they held 1.8 to 1.9 MiB, in Latin, Cyrillic and Chinese alike. The default of 2 MiB is above both.

For the chart values, the [capacity measurement](#capacity) renders a report of one heatmap at the
limit of one chart, 10,000 cells. It took 2.3 seconds in all on 1 CPU and 1.7 seconds on 2 CPUs,
the print in Chromium included. Meanwhile the server answered `/healthz` after up to 1.8 seconds on 1
CPU and 1.1 seconds on 2 CPUs. It added up to 240 MiB to the server's memory, less than the 260 MiB
of a render at the budget's defaults. On a laptop, drawing and checking the heatmap alone took 0.4
seconds; how the runner's longer wait divides between drawing, the data and Chromium on the same CPU
is not measured. The labels of the heatmap print only where every one fits, so none were drawn. With
every label drawn, at 1,200 points wide, the laptop took 0.9 seconds for 3 MiB of SVG instead of 1
MiB.

An operator with more memory may raise the limits up to their
[ceilings](configuration.md#ceilings), for example on a separate instance for large
reports.

### Data sets

A data set's memory and time grow with its cells, counted over every column of the input, also
those no block uses. The [capacity measurement](#capacity) read data sets
of 40 columns and summed them up with a pivot, in containers of 1 CPU and 1 GiB and of 2 CPUs and
2 GiB:

- Each million cells took about 70 to 85 MiB of memory. On 1 CPU, it held the server's thread for
  about 0.4 to 0.6 seconds, while the server answered nothing else.
- At the defaults, a data set of a million cells, 6 MiB of CSV, took 0.7 seconds and grew the small
  container by about 110 MiB. So it fits beside a render at the print budget's defaults.
- Four data sets of 2 million cells took what one of 8 million did, so the total of a request, not
  the count of its data sets, bounds the memory.
- The columns cost nothing of their own: a million cells in 10,000 columns took what 40 columns
  took.
- As JSON, the same cells take more than twice the bytes of CSV: a million cells took 6 MiB as CSV
  and 14 MiB as JSON. Raise the size with the cells when callers send JSON.

An operator may raise each limit up to its
[ceiling](configuration.md#ceilings). At 8 million cells, the ceiling of
`limits.data.cells` and `limits.data.totalCells`, a data set took about 850 MiB in the larger
container and held the thread about 3.3 seconds. On 1 CPU, at 0.4 to 0.6 seconds for each million
cells, that is about 3 to 5 seconds, close to the image's health check of 5 seconds. That was not
measured at this size. In 1 GiB it ended the server in one of three runs:
reading data that large ends Node.js itself, not only the job. Inline data sets also count against
the size of a request ([limits](../concepts/limits.md#the-size-of-a-request)), which `limits.requestBytes`
sets apart.

### Text blocks

A text block is converted and sanitised in Node.js, on the thread that answers every other request.
The [capacity measurement](#capacity) on 1 CPU:

- Each MiB of Markdown held the thread about 0.4 seconds. A block of 1 MiB, four times the default,
  took 1.5 seconds and about 420 MiB; one of 4 MiB took 5.4 seconds and about 920 MiB.
- The time of sanitising grows with the square of the nesting. 1,000 levels took about 0.2 seconds,
  5,000 about 1.5 seconds and 20,000 about 27 seconds, while the server answered nothing else.

An operator may raise each limit up to its [ceiling](configuration.md#ceilings). A
block of more source also needs `limits.text.outputBytes` raised with it, since its HTML is at least
as large; that ceiling follows the source's and was not measured on its own. It also needs the
print budget's `totalTextBytes` and `totalTextElements` for what it prints.

### Charts

The print budget bounds what the charts of a report cost together; the values of one chart,
`limits.chart.values`, bound how long it holds the server's thread. On 1 CPU, the
[capacity measurement](#capacity) found:

- A heatmap of 10,000 values, the default, held `/healthz` for up to 1.8 seconds. In an earlier
  run, one of 25,000 held it 4.3 seconds, and one of 40,000 left it unanswered within the image's
  health check of 5 seconds. Raising `limits.chart.values` lengthens that wait; raising the budget alone does not,
  since each chart holds the thread on its own.
- 1,000 series of 10 values took 5 seconds and held `/healthz` 4 seconds: the legend costs time
  of its own.
- 1,000 labels of 4,000 characters each took 1.4 seconds: a long label is measured and shortened.

An operator may raise each limit up to its [ceiling](configuration.md#ceilings). A
chart of more values also needs the budget's `chartValues` for them.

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
| `issuer`, `subject` | The issuer and the subject (`sub`) of the [access token](tokens.md#openid-connect) it signed in with, also on a 403; never the token. A 401, and a 503 `sign-in-unavailable`, has the `issuer` without a `subject` when the token names a configured one: the issuer it was checked against, not proof of who sent it. Some providers put an e-mail address in `sub`, which makes it personal data |
| `authReason` | Why a request got 401, such as `expired`, `audience` or `unknown_issuer`: one of a fixed list, never a value of the token. [Sign-in tokens](tokens.md#auth-reason) lists each with what to check |
| `jobId` | The [job](rest-api.md#jobs) the request created or reached, once it is the caller's: an id that names no job of the caller is not logged |
| `report` | The [report on the server](../concepts/reports.md) the request named, also when a print failed. A name the server does not have is not logged, and neither is a name the server refused to upload, read, change or delete |
| `tool` | The [MCP tool](mcp.md#the-tools) a call to `/mcp` named |
| `status` | The HTTP status of the answer. A caller that went away before its answer ended has none |
| `outcome` | `ok` below 400, else `error`; also `error` for an MCP tool call that failed, which answers 200 |
| `code` | The [problem's code](rest-api.md#answers), on a failure, also of a failed tool call |
| `path` | Where in the request's body the problem is: its `path`, or for `request-invalid` the first error's. A field name of the [schemas](rest-api.md#the-schemas) stays, and a number stays where it counts the items of a list; anything else the caller chose, such as a token group's name, is `*`: `/tokens/tokens/*/$value` |
| `step` | For `job-timeout`: the step that ran out of time, as the problem's `step` |
| `warnings` | The codes of the report's [warnings](problems.md#how-warnings-arrive), each once, comma-separated: of a render, a check or a tool call that had any, also of one that failed on them |
| `reason` | Why a request reached no route: `not_found`, `method_not_allowed` or `bad_request`. Why it has no `status`: `gone`, the connection ended before the answer, by the caller or by a stop past its grace period; `stalled`, the caller took nothing of its answer for [`server.stallTimeoutMs`](rest-api.md#connections); `broken`, the server broke its answer off |
| `error` | With `jobs-store-full`: the system's code, such as `ENOSPC` or `EACCES`, when `jobs.dir` did not take a new job's request or the [linked PDF](mcp.md#the-pdf) of a tool call; never a path |
| `ms` | The time from the request's first byte to its answer, in milliseconds |

The line of a request that went well is `info`; of a 4xx, `warn`; of a 5xx, `error`. An MCP tool
call that failed answers 200, and its line takes the level of its problem's status over REST, so
`report-too-large` is `warn`; a code no REST answer carries, such as `schema-block-unknown`, is
`warn` too. A JSON-RPC error of the protocol, such as an unknown tool or method, is no failed
tool call: its line is `info`. A caller that went away or stopped taking its answer is `warn`, an answer the server broke off
`error`. A text on a line is cut to 500 characters.

## Events { #events }

| `event` | When |
| --- | --- |
| `started` | The server listens: `url`, `logLevel`, `logFormat` (the format `auto` chose), `logAddress`. `auth` says how callers sign in: `none`, `tokens`, `oidc` or `tokens+oidc` ([tokens](tokens.md), [without sign-in](rest-api.md#running-without-sign-in)). Then `docs`: `served`, `off` or `none` ([the docs](rest-api.md#the-docs)), `webhooks`: `on` or `off` ([webhooks](webhooks.md)), `sandboxLevel`: `full` or `setuid` ([the sandbox level](../concepts/printing.md#the-sandbox-level)). `templates` names the operator's own templates, comma-separated, or says `none` ([your own templates](../concepts/templates.md#your-own-templates)), and `reports` the operator's reports of `reports.dir` in the same way ([reports on the server](../concepts/reports.md)). `none` there says nothing about [uploaded reports](../concepts/uploaded-reports.md): `uploads_found` has their number. Then its [capacity](#capacity): `slots`, `slotsFrom` and `waitList`, and `echarts` and `mermaid`: the versions of the two libraries the package carries in `dist/vendor/`, which `npm ls` and `npm audit` do not see |
| `browser_install` | At the start, at `info`, at every `log.level` but `off`: the print browser is missing or outdated and the server installs it, as `browser.autoInstall` says (`build`, `folder`) ([the print browser](cli.md#the-print-browser)) |
| `browser_installed` | At `info`, at every `log.level` but `off`: the install finished (`build`, and `removed`: the older builds removed from Pagestone's own folder, comma-separated). The browser starts next. Renders that came during the install wait for it, within their time limit |
| `ready` | At `info`, so not at `log.level` `warn`: the browser started and passed its check: `/readyz` now answers ready; with issuers but no static token, once an issuer's keys are read too. `sandbox` names the layers of the browser's sandbox, such as `namespaces+seccomp`, or `setuid` on a kernel without user namespaces and seccomp-bpf; every value is listed in [which layers run](../concepts/printing.md#which-layers-run) |
| `sandbox_unknown` | After the `ready` line, at `warn`, at every `log.level` but `off`: at the sandbox level `full`, the layers of the browser's sandbox could not be read, so the level could not check them (`sandbox`, `sandboxLevel`) ([the sandbox level](../concepts/printing.md#the-sandbox-level)) |
| `setuid_without_sign_in` | At the start, at `warn`, at every `log.level` but `off`: the server runs at the sandbox level `setuid` without sign-in on loopback, where a proxy on the same machine is not detected (`host`). It comes at every such start, also where no proxy is in front ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `sandbox_reduced` | After the `ready` line, at `warn`, at every `log.level` but `off`: at the sandbox level `setuid`, the browser runs, or may run, without the seccomp-bpf filter, or its layers could not be read (`sandbox`, `sandboxLevel`) ([the sandbox level](../concepts/printing.md#the-sandbox-level)) |
| `not_ready` | At `info`: a stop began. `/readyz` now answers 503, and the server finishes the requests it has |
| `stopped` | The server stopped after the running requests ended (`ms`): after `SIGTERM` or `SIGINT`, or after an `error` line that says why it stops |
| `report_broken` | At the start, and when a [changed file](../concepts/folders.md) is broken. The line is at `error`, at every `log.level` but `off`: a report of `reports.dir` has a problem or is over a limit of the folder, and requests that name it fail (`code` `report-broken`), unless `msg` says that its last good state still prints. One line for each problem, and one for all files over the number of reports; `msg` names the file, the place in it and what to do ([a broken report](../concepts/reports.md#a-broken-report)). For an [uploaded report](../concepts/uploads-setup.md#the-folder), checked once after the start, the line has its name (`report`) and its `owner` |
| `template_broken` | At the start, and when a [changed file](../concepts/folders.md) is broken. The line is at `error`, at every `log.level` but `off`: a template of `templates.dir` has a problem or is over a limit of the folder, and requests that use it fail (`code` `template-broken`), unless `msg` says that its last good state still prints. One line for each template, and one for all over the number of templates; `msg` names the file and the problem ([a broken template](templates.md#a-broken-template)) |
| `design_broken` | At the start, and when the file changed. At `error`, at every `log.level` but `off`: the operator's [design](../concepts/design-tokens.md#the-operators-design) has a problem. Every render fails with `design-broken`, unless `msg` says that its last good state still prints. One line for each problem; `msg` names the file, the place in it and the reason |
| `logo_broken` | The same for the operator's [logo](branding.md#the-logo): a cover without a logo of its own fails (`code` `branding-invalid` or `branding-unreadable`), unless `msg` says that its last good state still prints |
| `font_broken` | At the start, and when a [changed file](../concepts/folders.md) is broken. At `error`, at every `log.level` but `off`: a file of `fonts.dir` is no font Pagestone can print with, is over a limit, or is gone while the design needs it. Or the folder itself is missing or cannot be read since the start ([a folder that cannot be read](../concepts/fonts.md#a-folder-that-cannot-be-read)). `msg` names the file or `fonts.dir` and the reason, and says whether its last good state still prints ([a file that cannot be used](../concepts/fonts.md#a-file-that-cannot-be-used)) |
| `font_note` | At the start, and when the fonts changed, at `info`: a family has no bold or no regular file, or a file is too large for diagrams; `msg` says what prints instead ([your own fonts](../concepts/fonts.md#your-own-fonts)) |
| `default_template_unknown` | At the start, and when the templates changed. At `error`, at every `log.level` but `off`: no template has the name of [`templates.default`](templates.md#the-default-template), so a request that names no template fails |
| `folders_changed` | At `info`, at every `log.level` but `off`: the server took over a change of the operator's files. `added`, `changed`, `corrected` (broken before, and fine now without a change) and `removed` each hold names such as `templates/quarterly`, `reports/monitoring/sla-report`, `fonts/Corporate-Bold.ttf`, `design.file` and `branding.logo`, comma-separated ([changing files while the server runs](../concepts/folders.md)) |
| `folders_changing` | At `info`, at every `log.level` but `off`: these files changed again between two looks, such as during a copy. The server waits until two looks see the same. One line for each such change |
| `folder_untouched` | At `warn`, at every `log.level` but `off`: a folder (`setting`) is suddenly empty or cannot be read. Everything it held before still prints, and `msg` says when a restart helps ([an empty folder](../concepts/folders.md#an-empty-folder)) |
| `last_good_not_kept` | At `warn`, at every `log.level` but `off`: the last good state of the operator's files could not be written to `storage.dir` (`error`, the system's code, such as `ENOSPC`). The server goes on, and tries again with the next change ([after a restart](../concepts/folders.md#after-a-restart)) |
| `uploads_off` | At the start, at `info`: nobody can upload reports, and `msg` says why. At `warn`, at every `log.level` but `off`: a token or group has the right to, but `storage.dir` is not set ([uploaded reports](../concepts/uploads-setup.md#switch-it-on)) |
| `uploads_found` | At the start, at `info`, at every `log.level` but `off`: how many [uploaded reports](../concepts/uploaded-reports.md) there are (`reports`) and how many are in the trash (`trash`). 0 where you expect some: check whether the volume is mounted |
| `storage_made` | At the start, at `warn`, at every `log.level` but `off`: the folder of `storage.dir` did not exist, and the server made it. Expected at the first start, else its volume may not be mounted |
| `storage_volatile` | At the start, at `warn`, at every `log.level` but `off`: the folder of `storage.dir` goes with the container ([the folder](../concepts/uploads-setup.md#the-folder)) |
| `uploads_unavailable`, `uploads_available` | The folder of `storage.dir` cannot keep uploaded reports, and `msg` says why; and once it can again. Reports that can be read still print. At `error`, or at `info` where nobody has the right to upload. The server looks every hour |
| `report_in_both` | At `warn`, at every `log.level` but `off`: an uploaded report (`report`, `owner`) has the name of one in `reports.dir`. `msg` says who gets which, and how the operator gets the name back ([names](../concepts/uploaded-reports.md#names)) |
| `trash_emptied` | At `info`: reports that were in the trash long enough are gone for good (`removed`, comma-separated) |
| `report_not_tidied` | At `warn`: old files of an uploaded report could not be removed (`report`). It still prints, and the server tries again in an hour |
| `unread_variables` | At the start, at `warn`, at every `log.level` but `off`: the server was started with `PAGESTONE_` variables nothing reads (`variables`, their names, never their values). Its `msg` names the variable probably meant for each, such as `PAGESTONE_SERVER_PORT` for `PAGESTONE_PORT` ([checked before the start](configuration.md#checked-before-the-start)) |
| `no_sign_in` | At the start, at `warn`, at every `log.level` but `off`: the server has no sign-in and listens beyond loopback (`host`) ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `open_setuid` | At the start and every hour after it, at `warn`, at every `log.level` but `off`. The server has no sign-in, other machines may reach it (`host`, or its `server.publicUrl` or `server.allowedHosts`), and it runs at the sandbox level `setuid`, as `server.allowUnauthenticatedSetuid` allows ([running without sign-in](rest-api.md#running-without-sign-in)) |
| `token_expired` | At the start, at `warn`: a configured token has expired (`token`, its name). It gets 401 until its entry is removed or renewed |
| `issuer_loaded` | At `info`: the keys of an [issuer](tokens.md#the-issuers-keys) are read for the first time (`issuer`, `keys`, their number) |
| `issuer_unavailable` | At `warn`, at every `log.level` but `off`: the keys of an issuer could not be read (`issuer`, `error`, which says why). Its tokens get 503 until a later read succeeds, every 30 seconds, or keep the keys read before |
| `request` | A request that reached a route |
| `job` | A [job](rest-api.md#jobs) finished: `jobId`, `state` (`succeeded`, `failed` or `cancelled`), `report` as on a request's line, `outcome` (`error` for a failed job), the problem's `code`, `path` and `step` on a failure, as a request's line has them, the `warnings`' codes, and `ms` from its creation to its end. When `jobs.dir` did not take its PDF, `error` holds the system's code, such as `ENOSPC` or `EACCES`. A failed job's line is `warn`, or `error` when its problem is a 5xx; the others are `info`. The request that created it has a line with the same `jobId`. A [linked PDF](mcp.md#the-pdf) writes none: its request's line has the `jobId` |
| `job_not_removed` | At `warn`: an MCP client left before it got the link of its `render_report`, and the server could not remove the [linked PDF](mcp.md#the-pdf) (`jobId`, `outcome` `error`, and the system's code as `error`, such as `EACCES`). The file `<jobId>.pdf` may still be in the folder of `jobs.dir`, or without that setting in the server's own [`report-jobs-` folder](rest-api.md#jobs) under the system's temporary folder. The server does not try again before it stops, and the file no longer counts against `jobs.maxStoredBytes`: fix what `error` names, and delete the file if it is still there |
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
address is on a line unless `log.address` is `off` ([why](#settings)).

A line of a job holds its `jobId`. On a server without sign-in, the id is all a caller needs to
fetch the job's PDF ([jobs](rest-api.md#jobs)), so whoever reads the log can fetch it too, until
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
