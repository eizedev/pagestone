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

An older version lacks the security fixes that came after it. 0.1.0 lacks those of
[0.1.1](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md#011---2026-12-22): small requests
can hold up its server and take a lot of its memory, again and again. Go back to it only where you
trust everyone who can send it a request.

1. Take out what only the newer version knows. The older one does not start on a setting it does not
   know, such as `server.examples` in 0.1.0: it fails with `settings-invalid` and names it. It also refuses requests and templates that
   use newer blocks or fields.
2. Install the older version, here `0.1.0`:

    - **npm, installed globally.** The second command downloads the older version's print browser
      again if it uses another build, since the update removed that one:

        ```bash
        npm install --global pagestone@0.1.0
        pagestone install-browser
        ```

    - **npm as a service:** the commands of [its update](getting-started/service.md#update), with
      `pagestone@0.1.0` in place of `pagestone@latest`.
    - **MCP through `npx`:** write `pagestone@0.1.0` in place of `pagestone@0.1` in the
      [client's configuration](reference/mcp.md#over-stdio), and install that version's browser:

        ```bash
        npx -y pagestone@0.1.0 install-browser
        ```

    - **The container image:** [below](#container-way-back).

3. Restart what still runs the newer version: the server, and the AI client that started
   `pagestone mcp`.
4. Keep the older version until the fault is fixed: `latest` and the minor version, `0.1`, name the
   newer one again. Then report the fault as an [issue](https://github.com/eizedev/pagestone/issues).

### The container image { #container-way-back }

Each image brings its own browser. Choose the image by what the update was:

| The update was | Go back to |
| --- | --- |
| a weekly rebuild of the same version | the rebuild before it, `<version>-r<n>`, such as `0.1.0-r2` after a bad `0.1.0-r3`; before `r1`, the release itself, `0.1.0` |
| a new release | the last rebuild of the version before; `<version>` alone is the image as first released, without Debian's later fixes |

These tags never move. The [package page](https://github.com/eizedev/pagestone/pkgs/container/pagestone)
lists them, and `docker image ls --digests` the images still on the host.

Before you start the older image:

- Name every Compose file you started the server with, in the same order, and set the same variables.
  Without your own file, the server loses what it sets, such as sign-in.
- To check the signature first, use the [container page](getting-started/container.md)'s commands from
  `digest=` with the older tag, such as `0.1.0-r2`, in place of `0.1`. They set `PAGESTONE_IMAGE`, so
  leave out its line below.

In the clone the container page makes, name the image and start it. After a new release, first take
the files of the version before. `--no-build` makes a wrong tag fail, instead of building the clone
under its name:

```bash
git fetch --depth 1 origin tag v0.1.0
git checkout v0.1.0
export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.1.0-r2
docker compose --file docker/compose.yaml up --no-build --detach --wait --wait-timeout 120
```

A host [without user namespaces](getting-started/host.md#a-host-without-user-namespaces) needs its
second file. There, the last command is:

```bash
docker compose --file docker/compose.yaml --file docker/compose.setuid.yaml up --no-build --detach --wait --wait-timeout 120
```

If such a host runs the `docker run` line instead, set `PAGESTONE_IMAGE` to the older tag as above, stop
the container and run the line again.

## In the next release { #next }

### Diagrams are drawn with Mermaid 13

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

A mind map with `::icon` lines prints the names of the icons now.

What to do:

1. Print a report with each kind of diagram you use, and look at it before you update a server others
   use. A diagram can take more or less room, so a page may break elsewhere.
2. Split a diagram with too many connections, or raise
   [`limits.diagram.edges`](concepts/diagrams.md#limits).
3. If your renders fail on warnings, take the links out of your diagrams. `validate` does not find
   them, since it draws no diagrams. Where readers need a link, put it into a text block beside the
   diagram.
4. Take the `::icon` lines out of a mind map.

### More of a report's text counts { #text-limits }

The [print budget](concepts/limits.md#the-print-budget) has a new limit,
`limits.budget.totalOtherTextBytes`: the text outside text blocks, such as in tables, takes at most
2 MiB in the whole report.

Who is affected: reports with more such text. They need a raised `limits.budget.pages`, pages larger
than A4 or very small type: 100 pages of A4 in the default design hold about a quarter of the limit.
Such a report fails with [`report-too-large`](reference/problems.md#report-too-large), and the
message names the limit.

What to do: raise the limit, up to 8 MiB. More text takes
[more memory](reference/operations.md#the-print-budget).

### Some pictures, HTML texts and mirrors are refused

These inputs worked before. They are refused now, because the print browser reads them differently
from other programs, or they cost too much to check:

- a JPEG whose header breaks the format before its size, and an SVG drawing with an element inside a
  `<style>` element, both with [`block-image`](reference/problems.md#block-image). Save the picture
  again with an image program, and write the style as text only.
- an HTML text with more than 1,000 attributes on one element, or with more than 1,000 `option` and
  `slot` elements, both with [`text-too-complex`](reference/problems.md#text-too-complex).
- an HTML text whose `col` and `colgroup` elements span very many columns: each column counts as an
  element now, towards [`limits.budget.totalTextElements`](concepts/limits.md#the-print-budget).
- a mirror for `pagestone install-browser` whose address does not start with `http://` or `https://`.
  Write the whole address into [`PLAYWRIGHT_DOWNLOAD_HOST`](reference/cli.md).

### A wide table warns with `table-split`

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

## Releases

No release has a breaking change yet.
