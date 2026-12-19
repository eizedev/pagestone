---
title: Getting started
description: How to install Pagestone and print a first PDF. Pagestone has no release yet.
---

# Getting started

Pagestone has no release yet, so there is nothing to install. The first release, 0.1.0, comes as
the npm package `pagestone` and a container image, on Node.js 24.15 or later.

This section will hold one path per way in, each ending with a first PDF:

- the [container image](container.md), for operators, built from the repository until the release,
  and an untested [Kubernetes](kubernetes.md) example
- the command line, for scripts and CI
- the REST service, for applications: started with `pagestone-server`
  ([REST API](../reference/rest-api.md#starting-the-server))
- the MCP server, for AI clients: `pagestone mcp`, or `/mcp` of the REST service
  ([MCP tools](../reference/mcp.md))

The [milestones](https://github.com/eizedev/pagestone/milestones) show when each one arrives.

## How Pagestone reports problems

Pagestone prints where it can. What prints but looks poor, such as a chart that had to skip axis
labels, comes as a warning beside the PDF. Only what cannot print as sent fails, with a code. The
[problems](../reference/problems.md) page lists every code with what to do, and
`pagestone explain <code>` prints the same.

- **At your desk.** Check a request first with `pagestone validate request.json`, then render it.
  Read the warnings on standard error: each names its code, its place in the request and what to
  do.
- **Unattended.** Render with `--fail-on warning`, or have the operator set `render.failOn` to
  `warning`, so a render with warnings fails with exit code 1 instead of printing. Use `--json` for
  output a program reads, a [webhook](../reference/webhooks.md) for jobs, and the codes on the
  [log line](../reference/operations.md#lines) for alerts.
- **Many at once.** The REST service and its MCP tools render a few requests at once, and by
  default let two more requests of one caller wait. A caller is its token, or its address on a
  server without sign-in. A request past that gets 429 `server-busy` with `Retry-After`: send it
  again after that, or as a [job](../reference/rest-api.md#jobs). The
  [capacity](../reference/operations.md#capacity) says how many renders run at once.
- **From an AI client.** The [MCP tools](../reference/mcp.md#warnings) put the warnings first in
  their result and ask the model to tell the user before the PDF is used.

## What it takes on disk

Measured with the package as it builds today, installed with `npm install --omit=dev` on macOS
arm64. The sizes change with each release and differ a little on other systems.

| Part | About |
| --- | --- |
| the npm package, packed | 2.2 MiB |
| the package installed with its dependencies | 99 MiB, in 53 packages |
| Chromium's headless shell, from `pagestone install-browser` | 206 MiB |
| the [container image](container.md), its files counted inside it | 529 MiB on amd64, 551 MiB on arm64 |

Mermaid's browser build and ECharts' build come inside the package, so installing it pulls in
neither Mermaid nor ECharts.
The image's size is measured by CI's `image` job on Linux.
