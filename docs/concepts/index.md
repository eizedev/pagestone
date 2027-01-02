---
title: Concepts
description: The three parts of a Pagestone request - your content, a description of the report and your design - where the look of a report comes from, the steps of one render, and the three interfaces that take it.
---

# Concepts

A request to Pagestone has three parts, the same as on the [start page](../index.md#how-it-works).
The pages of this section explain each one as it is built.

| Part | What it is |
| --- | --- |
| Your content | [data](data.md) in JSON or CSV with the numbers and rows of the report; [text](text.md) in Markdown or HTML, sanitised and printed in the template's design; [pictures](../reference/blocks.md#image) in PNG or JPEG and [SVG drawings](svg.md) |
| A description of the report | the [report schema](../reference/schemas.md#the-report): which blocks go where, such as headings, text, tables, [charts](charts.md), [diagrams](diagrams.md). It can hold [named values](values.md) that change with each request, such as a customer. The operator can keep it [on the server](reports.md), and a request then only names it |
| Your design, optional | a [template](templates.md), one of the operator's, picked by name, or a design sent [for one print](templates.md#a-look-for-one-print). A template holds the whole look: colours, fonts, spacing and page measures as [design tokens](design-tokens.md), the logo and the layout |

The chosen template lays out the blocks with its design tokens and the [fonts](fonts.md). The
[locale](locale.md) says how numbers, dates and times read, with each aspect set on its own.

Chromium prints the result to PDF on a page that loads nothing and runs no script
([printing](printing.md)). Every SVG of a report passes the [SVG check](svg.md) first. The
[limits](limits.md) bound what one report prints, so that a job fits the memory an operator gives
it.

The same request gives the same PDF on every interface (REST, the command line and MCP), apart
from the creation date in its [metadata](printing.md#metadata).
[What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md) has the
whole picture, and [Pagestone in a chain](chain.md) shows it as the last step after other tools.

## Brand a report

The look of a report comes from a [template](templates.md), and only from there. The request's `template` names
one or sends [a design of its own](templates.md#a-look-for-one-print), and the operator sets a [default template](../reference/templates.md#the-default-template) whose look every
report gets. [Your company design](../getting-started/company-design.md) sets yours.

One part can come with the report: a [cover](../reference/layout-blocks.md#cover) may bring a `logo` of its own,
such as a customer's. It takes `mediaType` (`image/png`, `image/jpeg` or `image/svg+xml`), `alt` and
`content`: the picture as base64. Make that text from a file with
`base64 < logo.png | tr -d '\n' > logo.b64` in a POSIX shell, or with
`[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path logo.png))) | Set-Content -NoNewline logo.b64`
in PowerShell. The text in `logo.b64` is the value of `content`.

The [branding settings](../reference/branding.md) are for the operator: they put the
operator's name and links on the service, its messages and the PDF's metadata, not on the look of
a report.

## What stays on the server

Keeping something on the server is always a choice. A report's description and a template's design can lie there, or come
with each request.

| How you print | What stays |
| --- | --- |
| `POST /v1/render`, and the command line | neither the request nor the PDF: the PDF is in the answer or in your file |
| a [job](../reference/rest-api.md#jobs) | the request until it starts to render, the PDF until it expires: 1 hour unless the operator sets another time, or until you delete the job |
| [MCP over HTTP](../reference/mcp.md#the-pdf) | the PDF behind its link, for at most an hour |
| MCP on your own machine | the PDF, as a file in the folder you chose |

The server's log has a line for each request: when, which route, how it ended, and the caller's address and the name of
its token. It holds [nothing of what you sent](../reference/operations.md#privacy), unless the operator sets it to `debug`. The
[security baseline](../security.md) names the tests behind this, and what a crash leaves until the next start.

## One render

A render takes these steps:

![One render inside Pagestone: it validates the request and its template; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-light.svg#only-light){ .layout-wide }
![One render inside Pagestone: it validates the request and its template; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-dark.svg#only-dark){ .layout-wide }
![One render inside Pagestone: it validates the request and its template; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-narrow-light.svg#only-light){ .layout-narrow }
![One render inside Pagestone: it validates the request and its template; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-narrow-dark.svg#only-dark){ .layout-narrow }

## The time limit of a render

Each step of [one render](#one-render) has limits of its own, such as the template's 10 seconds.
One time limit covers all of them together, so a render of many slow steps still ends. On the
[REST server](../reference/rest-api.md#the-time-limit) it also covers the wait for a render's turn.
It is 60 seconds by default. The setting `limits.jobTimeoutMs` changes it
([configuration](../reference/configuration.md)). A [job](../reference/rest-api.md#jobs) of the
REST server has a limit of its own, `jobs.timeoutMs`, and its wait does not count against it.

When the time runs out, the render fails with `job-timeout`, and the error's `step` names the step
that was running: `queue`, `data`, `diagrams`, `blocks`, `template` or `print`. What the render
started stops at once: the template's worker ends, and the browser context of the print or of a
diagram closes with its page.
The browser itself stays and serves the next render. A job its caller cancels stops the same way.

A step that has not stopped 10 seconds after the time ran out is no longer waited for: the render
fails then. A browser page left running that way counts as stuck. Its browser takes no new render
and closes once its other renders ended, and the next render starts a fresh browser. Such work
usually ends when its browser closes. Until it does, the REST server's `/readyz` answers 503: the
process holds work it cannot end, and a restart frees it. Starting the browser has a limit of its
own, `limits.browserStartMs`, 30 seconds by default. A start that takes longer fails with `browser-launch`,
and a later render starts a fresh browser. `/readyz` answers 503 too while such a start goes on.

Reading the data and rendering one block run on the main thread and cannot be interrupted while they
run. Their own limits bound them. On a laptop, reading the data at the request's limit of 2 million
cells took about 0.25 s, and a table with 30 MB of text about 1.5 s. A pivot over 100,000 rows took
up to 0.15 s, measured on an Apple M4. A render stops between blocks, so a report of many such
blocks ends at the time limit too, and other work runs between its blocks.
