---
title: Upgrading from 0.3 to 0.4
description: What to change in your setup when you go from Pagestone 0.3 to 0.4 - each break with who is affected and what to do.
---

# Upgrading from 0.3 to 0.4 { #from-0-3 }

This page holds the breaks of 0.4. The [upgrading page](upgrading.md) has those of later releases, and the way
back after an update.

Requests and reports of 0.3 go on working, except where a section below says so. Uploads stay off until
you switch them on.

## Take 0.4 { #take-0-4 }

From 0.3, go straight to the newest version: the steps of [Take 0.6](upgrading.md#take-0-6), with `0.3` where they say
`0.5`. Then read the sections below and those of the later releases on the [upgrading page](upgrading.md#releases).

## MCP takes one message per request { #mcp-one-message }

`POST /mcp` takes one JSON-RPC message per request. An array of them, which only the MCP revision 2025-03-26
knew, gets 400 with a JSON-RPC error, and none of them runs.

Who is affected: people with an MCP client of their own that sends arrays.

What to do: send each message in a request of its own. Clients made with an MCP SDK
do so already, unless they were told to send arrays.

## A broken template no longer stops the start { #broken-template }

One [broken template](reference/templates.md#a-broken-template) in `templates.dir` stopped the server
and the command line with exit code 2. Now they start without it, and only a request that uses it
fails, with [`template-broken`](reference/problems.md#template-broken). Files and folders in
`templates.dir` that are no template are left out.

Who is affected: people who relied on the failed start to find a broken template, such as in a
deployment.

What to do: run `pagestone reports` with the server's settings before you start the server. It ends with exit
code 1 and names every broken template and report. Or watch the server's log for the event
`template_broken`.

## A folder in `reports.dir` is an area { #report-areas }

The server ignored folders in [`reports.dir`](concepts/reports.md#the-folder). Now each is an area, and a
`.json` file in it is a report, such as `monitoring/sla-report`.

Who is affected: people who keep `.json` files in such a folder that callers must not see, such as
drafts or old versions. The [list](concepts/reports.md#the-list) shows them, and everyone who may render
may print them.

What to do: move these files out of `reports.dir`, or give their folder a name that starts with a dot.

## No report is named `versions` { #versions-reserved }

The name `versions` is reserved. A file `versions.json` in [`reports.dir`](concepts/reports.md#the-folder)
is a [broken report](concepts/reports.md#a-broken-report) now, and the log names it.

Who is affected: people whose report on the server has this name.

What to do: rename the file, and use the new name in the requests.

## MCP clients reconnect { #mcp-uploads }

`render_report`, `validate_report` and `start_job` take a request with the new field `reportVersion`, and
`get_schema` returns it. A server that takes [uploaded reports](concepts/uploaded-reports.md) also has
[more tools](reference/mcp.md#uploaded-reports), and describes `list_reports` and `get_schema` anew.

Who is affected: people who use the MCP tools.

What to do: reconnect the client, or restart it.

## A changed file counts without a restart { #changes-count }

The server read `templates.dir` and `reports.dir` only when it started. Now it takes changes over
[while it runs](concepts/folders.md).

Who is affected: people who change files in these folders and expect them to count from the next restart.

What to do: prepare changes in another folder and copy them in when they are to count. Or switch the
looks off with [`folders.reloadMs`](reference/configuration.md#the-folders) set to `0`.
