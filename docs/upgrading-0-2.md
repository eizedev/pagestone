---
title: Upgrading from 0.2 to 0.3
description: What to change in your setup when you go from Pagestone 0.2 to 0.3 - the pin of the image or the package, and what prints differently, with who is affected and what to do.
---

# Upgrading from 0.2 to 0.3 { #from-0-2 }

This page holds what 0.3 changes in your setup. The [upgrading page](upgrading.md) has later releases, and
the way back after an update.

Requests and reports of 0.2 go on working. Only pivots can print differently, as the sections below say.

## Take 0.3 { #take-0-3 }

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

## MCP clients reconnect

The [MCP server](reference/mcp.md#the-tools) has a new tool, `list_reports`, and the tools that take a
request describe it anew: it can name a [report on the server](concepts/reports.md) and give
[named values](concepts/values.md).

Who is affected: people who use Pagestone from an AI client. The tools they had work as before.

What to do: restart the client, or reconnect it to the server, once 0.3 runs.

## Numbers in pivots follow the language

A number in a pivot's heading or in a list of distinct values has the decimal mark of the report's
language, such as `1234,5` for `de-DE` instead of `1234.5`
([words and locale](reference/blocks.md#words-and-locale)). A text filter with `on: "label"` reads the
number as it prints too.

Who is affected: reports with a pivot whose language writes a decimal comma. Only such a filter on a
column of numbers can select other rows, and so change totals: one that looks for a comma finds
`1234,5` now. One that looks for `1234.5` works as before.

What to do: if a view has such a filter with a comma in its `value`, print the report and check it.

## A custom sort without items prints { #custom-sort }

A pivot's sort with `"by": "custom"` and no `items` failed with `block-view` and the issue
`sortNoItems`. Now it prints without a warning: month and day names in calendar order, any other
field by label ([words and locale](reference/blocks.md#words-and-locale)).

Who is affected: people whose views come from a script or a person and may lack `items` by mistake.
Views that printed before print the same.

What to do: where the order matters, check before you send the view that a custom sort has its `items`.
