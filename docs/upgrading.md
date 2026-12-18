---
title: Upgrading
description: What to change in your setup when a Pagestone release breaks something, release by release.
---

# Upgrading

This page says what to do when a release of Pagestone breaks your setup: each break, who is
affected and the steps, release by release. The [changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md)
marks each break **Breaking** and links its section here. [Versioning](versioning.md) says which
releases may break something.

A release that changes the description or the schema of an [MCP tool](reference/mcp.md#the-tools)
says so here too: MCP clients must reconnect to see it.

No release has a breaking change yet.

## In the next release { #next }

### The MCP tools describe warnings

Who is affected: MCP clients. The descriptions of `validate_report`, `render_report` and `get_job`,
and their output schemas, now name the report's [warnings](reference/mcp.md#warnings).

`validate_report` now checks a request as `POST /v1/validate` does, data and blocks too. Over
HTTP it takes its turn in the wait list, so it can answer `server-busy` and `job-timeout` as a
render does.

What to do: reconnect the client, so it reads the new descriptions.

<!-- The first break adds a section "In the next release { #next }" above the releases; RELEASING.md
says how a release renames it. Each break looks like this:

### The request field `oldField` is now `newField`

Who is affected: callers that send `oldField`.

What to do: send `newField` instead.
-->
