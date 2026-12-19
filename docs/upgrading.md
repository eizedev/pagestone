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

## After an npm update

A Pagestone release may print with a newer build of the print browser. After `npm update`, the
first `render` in a terminal asks whether to download it. Scripts, the renders of `pagestone mcp`
and the server download nothing unless `browser.autoInstall` is set; they fail with
`browser-missing` until the build is installed
([the print browser](reference/cli.md#the-print-browser)). Pagestone removes the older builds in
its own folder once the new one is installed. The container image brings the matching build with
each release.

A browser that `pagestone install-browser` put into Playwright's shared folder before Pagestone had
a folder of its own is not used or removed any more. If no other tool needs it, remove its
`chromium_headless_shell-*` folder from `~/.cache/ms-playwright` (Linux),
`~/Library/Caches/ms-playwright` (macOS) or `%LOCALAPPDATA%\ms-playwright` (Windows): about 200 MiB.

## Releases

No release has a breaking change yet.

<!-- The first break adds a section "In the next release { #next }" above the releases; RELEASING.md
says how a release renames it. Each break looks like this:

### The request field `oldField` is now `newField`

Who is affected: callers that send `oldField`.

What to do: send `newField` instead.
-->
