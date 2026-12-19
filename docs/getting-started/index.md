---
title: Getting started
description: How to install Pagestone and print a first PDF, how it reports problems, and what it takes on disk. Pagestone has no release yet.
---

# Getting started

Pagestone has no release yet, so for now you build it from the repository. The first release, 0.1.0,
will be the npm package `pagestone` and a container image, on Node.js 24 from 24.15, or Node.js 26
or later.

Each of these guides ends with a first PDF:

- the [quick start](quick-start.md): the [command line](quick-start.md#command-line) for scripts
  and CI, the [REST service](quick-start.md#rest) for applications, and
  [MCP](quick-start.md#mcp) for AI clients
- the [container image](container.md), for operators, and an untested [Kubernetes](kubernetes.md)
  example

[Pagestone in a chain](../concepts/chain.md) follows one document from another tool to your own
PDF, with an AI client or a script.

## How Pagestone reports problems

Pagestone prints whatever it can. When something prints but looks poor, such as a chart that had
to skip axis labels, you get a warning with the PDF. A render fails, with a code, only when the
request cannot print as sent. The
[problems](../reference/problems.md) page lists every code with what to do, and
`pagestone explain <code>` prints the same.

- **At your desk.** Check a request first with `pagestone validate request.json`, then render it.
  Read the warnings on standard error: each names its code, its place in the request and what to
  do.
- **Unattended.** Render with `--fail-on warning`, or have the operator set `render.failOn` to
  `warning`, so a render with warnings fails with exit code 1 instead of printing. Use `--json` for
  output a program reads, a [webhook](../reference/webhooks.md) for jobs, and the codes on the
  [log line](../reference/operations.md#lines) for alerts.
- **From an AI client.** The [MCP tools](../reference/mcp.md#warnings) put the warnings first in
  their result and ask the model to tell the user before the PDF is used.

## What it takes on disk

Measured on the package as it builds today, installed with `npm install --omit=dev` on macOS
arm64. The sizes change with each release and differ a little on other systems.

| Part | About |
| --- | --- |
| the npm package, packed | 2.2 MiB |
| the package installed with its dependencies | 99 MiB, in 53 packages |
| Chromium's headless shell, installed in its folder ([the print browser](../reference/cli.md#the-print-browser)) | 206 MiB on disk |
| the [container image](container.md), its files counted inside it | 529 MiB on amd64, 551 MiB on arm64 |

The package carries its own builds of Mermaid and ECharts, so it does not install either as a
dependency.
The image's size is measured by CI's `image` job on Linux.
