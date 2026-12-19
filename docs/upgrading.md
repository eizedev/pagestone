---
title: Upgrading
description: What to change in your setup when a Pagestone release breaks something, release by release.
---

# Upgrading

This page says what to do when a release of Pagestone breaks your setup: each break, who is
affected and the steps, release by release. The [changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md)
marks each break **Breaking** and links its section here. [Versioning](versioning.md) says which
releases may break something.

After each update of the npm package, run `pagestone install-browser`: a new version may print
with a new build of the browser ([the print browser](reference/cli.md#the-print-browser)).

A release that changes the description or the schema of an [MCP tool](reference/mcp.md#the-tools)
says so here too: MCP clients must reconnect to see it.

No release has a breaking change yet.

<!-- The first break adds a section "In the next release { #next }" above the releases; RELEASING.md
says how a release renames it. Each break looks like this:

### The request field `oldField` is now `newField`

Who is affected: callers that send `oldField`.

What to do: send `newField` instead.
-->
