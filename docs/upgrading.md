---
title: Upgrading
description: What to change in your setup when a Pagestone release breaks something, release by release, what an npm update needs, and how to go back to the version before.
---

# Upgrading

This page says what to do when a release of Pagestone breaks your setup: each break, who is
affected and the steps, release by release. The [changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md)
marks each break **Breaking** and links its section here. [Versioning](versioning.md) says which
releases may break something.

A release that changes the description or the schema of an [MCP tool](reference/mcp.md#the-tools)
says so here too: MCP clients must reconnect to see it.

## After an npm update

A Pagestone release may print with a newer build of the print browser. After `npm update`, the
first `render` in a terminal asks whether to download it. Scripts, the renders of `pagestone mcp`
and the server download nothing unless `browser.autoInstall` is set; they fail with
`browser-missing` until the build is installed
([the print browser](reference/cli.md#the-print-browser)). Pagestone removes the older builds in
its own folder once the new one is installed. The container image brings the matching build with
each release.

## Go back after an update { #way-back }

Install the version you had before. Nothing needs converting back: the server keeps only its jobs,
and [their files](reference/rest-api.md#jobs) end with every restart, also with this one.

An older version lacks the security fixes that came after it. 0.2.1 lacks those of
[0.3.0](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md#030---2026-12-30). Go back to it only
where you trust everyone who can send it a request.

1. Take out what only the newer version knows. The older one does not start on a setting in the
   configuration file it does not know, such as `reports.dir` in 0.2.1: it fails with
   `settings-invalid` and names it. Set as a variable, such as `PAGESTONE_REPORTS_DIR`, it only logs a
   warning, and calls that name a report fail. It also refuses requests and templates that use newer
   blocks or fields.
2. Install the older version, here `0.2.1`:

    - **npm, installed globally.** The second command downloads the older version's print browser
      again if it uses another build, since the update removed that one:

        ```bash
        npm install --global pagestone@0.2.1
        pagestone install-browser
        ```

    - **npm as a service:** the commands of [its update](getting-started/service.md#update), with
      `pagestone@0.2.1` in place of `pagestone@latest`.
    - **MCP through `npx`:** write `pagestone@0.2.1` in place of `pagestone@0.3` in the
      [client's configuration](reference/mcp.md#over-stdio), and install that version's browser:

        ```bash
        npx -y pagestone@0.2.1 install-browser
        ```

    - **The container image:** [below](#container-way-back).

3. Restart what still runs the newer version: the server, and the AI client that started
   `pagestone mcp`.
4. Keep the older version until the fault is fixed: `latest` and the minor version, `0.3`, name the
   newer one again. Then report the fault as an [issue](https://github.com/eizedev/pagestone/issues).

### The container image { #container-way-back }

Each image brings its own browser. Choose the image by what the update was:

| The update was | Go back to |
| --- | --- |
| a weekly rebuild of the same version | the rebuild before it, `<version>-r<n>`, such as `0.3.0-r2` after a bad `0.3.0-r3`; before `r1`, the release itself, `0.3.0` |
| a new release | the last rebuild of the version before; `<version>` alone is the image as first released, without Debian's later fixes |

These tags never move. The [package page](https://github.com/eizedev/pagestone/pkgs/container/pagestone)
lists them, and `docker image ls --digests` the images still on the host.

Before you start the older image:

- Name every Compose file you started the server with, in the same order, and set the same variables.
  Without your own file, the server loses what it sets, such as sign-in.
- To check the signature first, use the [container page](getting-started/container.md)'s commands from
  `digest=` with the older tag, such as `0.2.1`, in place of `0.3`. They set `PAGESTONE_IMAGE`, so
  leave out its line below.

In the clone the container page makes, name the image and start it: here `0.2.1`, or its last rebuild
if the package page lists one. After a new release, first take the files of the version before. `--no-build` makes a wrong tag fail, instead of building the clone
under its name:

```bash
git fetch --depth 1 origin tag v0.2.1
git checkout v0.2.1
export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.2.1
docker compose --file docker/compose.yaml up --no-build --detach --wait --wait-timeout 120
```

A host [without user namespaces](getting-started/host.md#a-host-without-user-namespaces) needs its
second file. There, the last command is:

```bash
docker compose --file docker/compose.yaml --file docker/compose.setuid.yaml up --no-build --detach --wait --wait-timeout 120
```

If such a host runs the `docker run` line instead, set `PAGESTONE_IMAGE` to the older tag as above, stop
the container and run the line again.

## Releases

### From 0.2 to 0.3 { #from-0-2 }

Requests and reports of 0.2 go on working. Only pivots can print differently, as the sections below say.

#### Take 0.3 { #take-0-3 }

An image or a package pinned to `0.2`, as the pages of 0.2 showed it, never becomes 0.3, and 0.2 gets
no more fixes. So change the pin:

- **npm, installed globally:** run `npm install --global pagestone@0.3`, then
  `pagestone install-browser`. Restart what still runs 0.2: a `pagestone-server` you started, and an
  AI client that started `pagestone mcp`.
- **npm as a service:** the commands of [its update](getting-started/service.md#update).
- **MCP through `npx`:** write `pagestone@0.3` in place of `pagestone@0.2` in the
  [client's configuration](reference/mcp.md#over-stdio), run
  `npx -y pagestone@0.3 install-browser`, and restart the client.
- **The container image from the Compose file:** in the clone, run
  `git fetch --depth 1 origin tag v0.3.0` and `git checkout v0.3.0`. Then run both blocks of the
  [container page](getting-started/container.md#container-image) again, from `digest=`.
- **The container image from the Compose file without a clone**, as
  [Try it](getting-started/index.md#try-it) sets it up: in its folder, `pagestone-try`, run the
  lines of the tab "Docker Compose" again, from the first `curl`.
- **The container image from a `docker run` line:** write `:0.3` in place of `:0.2`, and fetch the
  `seccomp.json` of `v0.3.0` if the line names one.
- **Kubernetes:** the steps of [its update](getting-started/kubernetes.md#update).

#### MCP clients reconnect

The [MCP server](reference/mcp.md#the-tools) has a new tool, `list_reports`, and the tools that take a
request describe it anew: it can name a [report on the server](concepts/reports.md) and give
[named values](concepts/values.md).

Who is affected: people who use Pagestone from an AI client. The tools they had work as before.

What to do: restart the client, or reconnect it to the server, once 0.3 runs.

#### Numbers in pivots follow the language

A number in a pivot's heading or in a list of distinct values has the decimal mark of the report's
language, such as `1234,5` for `de-DE` instead of `1234.5`
([words and locale](reference/blocks.md#words-and-locale)). A text filter with `on: "label"` reads the
number as it prints too.

Who is affected: reports with a pivot whose language writes a decimal comma. Only such a filter on a
column of numbers can select other rows, and so change totals: one that looks for a comma finds
`1234,5` now. One that looks for `1234.5` works as before.

What to do: if a view has such a filter with a comma in its `value`, print the report and check it.

#### A custom sort without items prints { #custom-sort }

A pivot's sort with `"by": "custom"` and no `items` failed with `block-view` and the issue
`sortNoItems`. Now it prints without a warning: month and day names in calendar order, any other
field by label ([words and locale](reference/blocks.md#words-and-locale)).

Who is affected: people whose views come from a script or a person and may lack `items` by mistake.
Views that printed before print the same.

What to do: where the order matters, check before you send the view that a custom sort has its `items`.

### From 0.1 to 0.2 { #from-0-1 }

#### Take 0.2 { #take-0-2 }

An image or a package pinned to `0.1`, as the pages of 0.1 showed it, never becomes 0.2, and 0.1 gets
no more fixes. Read the breaks below, then change the pin:

- **npm, installed globally:** run `npm install --global pagestone@0.2`, then
  `pagestone install-browser`. Restart what still runs 0.1: a `pagestone-server` you started, and an
  AI client that started `pagestone mcp`.
- **npm as a service:** the commands of [its update](getting-started/service.md#update).
- **MCP through `npx`:** write `pagestone@0.2` in place of `pagestone@0.1` in the
  [client's configuration](reference/mcp.md#over-stdio), run
  `npx -y pagestone@0.2 install-browser`, and restart the client.
- **The container image from the Compose file:** in the clone, run
  `git fetch --depth 1 origin tag v0.2.1` and `git checkout v0.2.1`. Then run both blocks of the
  [container page](getting-started/container.md#container-image) again, from `digest=`.
- **The container image from the Compose file without a clone**, as
  [Try it](getting-started/index.md#try-it) sets it up: in its folder, `pagestone-try`, run the
  lines of the tab "Docker Compose" again, from the first `curl`.
- **The container image from a `docker run` line:** write `:0.2` in place of `:0.1`, and fetch the
  `seccomp.json` of `v0.2.1` if the line names one.
- **Kubernetes:** the steps of [its update](getting-started/kubernetes.md#update).

#### Diagrams are drawn with Mermaid 13

Every [diagram](concepts/diagrams.md) looks different, and a few that printed before are refused.

Who is affected: reports with diagrams. A diagram fails now if it has

- more than 500 connections in a kind other than a flowchart, such as the messages of a sequence
  diagram, the transitions of a state diagram or the relationships of a class diagram. These
  connections count as edges now ([`diagram-too-many-edges`](reference/problems.md#diagram-too-many-edges))
- more than 100 groups inside each other ([`diagram-content`](reference/problems.md#diagram-content)).

A diagram with a link prints without it, with the warning
[`diagram-content-dropped`](reference/problems.md#diagram-content-dropped). So a render that
[fails on warnings](reference/problems.md#failing-on-warnings) fails for it, also where 0.1.1 left the
link out without a warning, such as in a label. Before, a `click` with an address failed every render.
A link in an unusual spelling can still be left out
[without a warning](concepts/diagrams.md#what-a-diagram-can-and-cannot-do).

A mind map with `::icon` lines prints the names of the icons now.

Mermaid 13 brings no ELK layout, which 0.1 used for every flowchart. Flowcharts print with Mermaid's
usual layout now, also one that asks for ELK with `flowchart-elk` or `layout: elk`. There is no
warning, but boxes and lines can stand in other places.

What to do:

1. Print a report with each kind of diagram you use, and look at it before you update a server others
   use. A diagram can take more or less room, so a page may break elsewhere.
2. Split a diagram with too many connections, or raise
   [`limits.diagram.edges`](concepts/diagrams.md#limits).
3. If your renders fail on warnings, take the links out of your diagrams. `validate` does not find
   them, since it draws no diagrams. Where readers need a link, put it into a text block beside the
   diagram.
4. Take the `::icon` lines out of a mind map.

#### More of a report's text counts { #text-limits }

The [print budget](concepts/limits.md#the-print-budget) has a new limit,
`limits.budget.totalOtherTextBytes`: the text outside text blocks, such as in tables, takes at most
2 MiB in the whole report.

Who is affected: reports with more such text. They need a raised `limits.budget.pages`, pages larger
than A4 or very small type: 100 pages of A4 in the default design hold about a quarter of the limit.
Such a report fails with [`report-too-large`](reference/problems.md#report-too-large), and the
message names the limit.

What to do: raise the limit, up to 8 MiB. More text takes
[more memory](reference/operations.md#the-print-budget).

#### Some pictures, HTML texts and mirrors are refused { #refused-inputs }

These inputs worked before. They are refused now, because the print browser reads them differently
from other programs, or they cost too much to check.

Who is affected: reports and scripts with

- a JPEG whose header breaks the format before its size, or an SVG drawing with an element inside a
  `<style>` element ([`block-image`](reference/problems.md#block-image))
- an HTML text with more than 1,000 attributes on one element, or with more than 1,000 `option` and
  `slot` elements ([`text-too-complex`](reference/problems.md#text-too-complex))
- an HTML text whose `col` and `colgroup` elements span very many columns: each column counts as an
  element now ([`report-too-large`](reference/problems.md#report-too-large))
- a mirror for `pagestone install-browser` whose address does not start with `http://` or `https://`.

What to do:

- Save the JPEG again with an image program. In the drawing, write the style as text only.
- Take the extra attributes and the `option` and `slot` elements out of the HTML text.
- Let `span` name no more columns than the table has, or raise
  [`limits.budget.totalTextElements`](concepts/limits.md#the-print-budget).
- Write the mirror's whole address into [`PLAYWRIGHT_DOWNLOAD_HOST`](reference/cli.md).

#### An answer nobody takes ends after 60 s { #stalled-answers }

Who is affected: callers of the server that pause longer than 60 s in the middle of an answer, and
proxies that pass answers on as their own caller reads them. The download breaks off, and the
server's log line has the `reason` `stalled`. A slow download that goes on is not affected.

What to do: raise [`server.stallTimeoutMs`](reference/rest-api.md#connections).

#### A wide table warns with `table-split`

A table whose columns do not fit side by side prints in
[smaller text, then in parts](concepts/tables.md#wide-tables), instead of breaking its numbers.

Who is affected: callers and scripts that look for the code `table-too-wide` in the warnings of a
render, and templates of your own that name their `page`. A render that fails on warnings fails for `table-split` as it did for `table-too-wide`; a
table that fits in smaller text gives no warning any more. When the parts take a report over a limit of its cells, text, pages or
HTML, its tables print as a whole, with `table-too-wide` as before. That second attempt shares the
[time limit](reference/rest-api.md#the-time-limit) of the job.

What to do:

- Look for [`table-split`](reference/problems.md#table-split) as well as `table-too-wide`.
- In a template of your own that names its `page`, keep the cells at the design's text size and
  padding. The columns are measured with them.
