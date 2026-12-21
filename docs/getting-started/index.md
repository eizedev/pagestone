---
title: Getting started
description: How to install Pagestone and print a first PDF, how it reports problems, and what it takes on disk.
---

# Getting started

Pagestone comes as the npm package `pagestone`, for Node.js 24 from 24.15, or Node.js 26 or later,
and as a container image that brings everything it needs. The image also runs on older hosts, such
as a NAS with Linux 4.4 ([how](container.md#older-host)).

Each of these guides ends with a first PDF:

- the [quick start](quick-start.md): the [command line](quick-start.md#command-line) for scripts
  and CI, the [REST service](quick-start.md#rest) for applications, and
  [MCP](quick-start.md#mcp) for AI clients
- the [container image](container.md), tried with [two commands](container.md#try-it), for
  operators, and an untested [Kubernetes](kubernetes.md)
  example
- the [npm server as a service](service.md), for operators who run it on a host without a
  container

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

Measured on the package installed with `npm install --omit=dev` on macOS arm64. They differ a
little on other systems.

| Part | About |
| --- | --- |
| the npm package, packed | 2.3 MiB |
| the package installed with its dependencies | 117 MiB, in 58 packages |
| Chromium's headless shell, installed in its folder ([the print browser](../reference/cli.md#the-print-browser)) | 210 MiB on disk |
| the [container image](container.md), its files counted inside it | 579 MiB on amd64, 599 MiB on arm64 |

The package carries its own builds of Mermaid and ECharts, so it does not install either as a
dependency. Their licences, with those of the libraries their builds hold, are beside them in the
installed package's `dist/vendor/` folder; Mermaid's are in `mermaid/THIRD_PARTY_LICENSES.txt` there.
The image's size is measured by CI's `image` job on Linux.
