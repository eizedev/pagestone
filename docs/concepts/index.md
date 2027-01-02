---
title: Concepts
description: The three parts of a Pagestone request - your content, a description of the report and your design - how to brand a report, the steps of one render, and the three interfaces that take it.
---

# Concepts

A request to Pagestone has three parts, the same as on the [start page](../index.md#how-it-works).
The pages of this section explain each one as it is built.

| Part | What it is |
| --- | --- |
| Your content | [data](data.md) in JSON or CSV with the numbers and rows of the report; [text](text.md) in Markdown or HTML, sanitised and printed in the report's design; [pictures](../reference/blocks.md#image) in PNG or JPEG and [SVG drawings](svg.md) |
| A description of the report | the [report schema](../reference/schemas.md#the-report): which blocks go where, such as headings, text, tables, [charts](charts.md), [diagrams](diagrams.md). It can hold [named values](values.md) that change with each request, such as a customer. The operator can keep it [on the server](reports.md), and a request then only names it |
| Your design, optional | [design tokens](design-tokens.md) in the DTCG format: colours, fonts, spacing, page measures; and a [template](templates.md), one of the operator's, picked by name |

The chosen template lays out the blocks with the design tokens and the [fonts](fonts.md). The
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

Three things give a report its look, each on a page of its own:

- **Colours, fonts and the page:** the [design tokens](design-tokens.md) in the request's `tokens`
  field, a design in the [DTCG format](design-tokens.md#the-format). A token such as
  `color.accent` changes every template that uses it. An operator can set a design for every report
  ([the order of the designs](design-tokens.md#the-order-of-the-designs)).
- **The logo:** the `logo` of a [cover](../reference/layout-blocks.md#cover), a block that goes
  into a section like any other. It takes `mediaType` (`image/png`, `image/jpeg` or `image/svg+xml`), `alt` and
  `content`: the picture as base64. Make that text from a file with
  `base64 < logo.png | tr -d '\n' > logo.b64` in a POSIX shell, or with
  `[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path logo.png))) | Set-Content -NoNewline logo.b64`
  in PowerShell. The text in `logo.b64` is the value of `content`. An operator can set one logo
  for every cover that sends none, with the setting `branding.logo`.
- **The layout:** the [template](templates.md) the request's `template` names, one of the built-in
  ones or the operator's own, else the operator's [default template](../reference/templates.md#the-default-template).

[Your company design](../getting-started/company-design.md) sets a design, a logo and fonts for every report at once.

The other [branding settings](../reference/branding.md) are for the operator: they put the
operator's name and links on the service, its messages and the PDF's metadata, not on the look of
a report.

## One render

A render takes these steps:

![One render inside Pagestone: it validates the request and its design; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-light.svg#only-light){ .layout-wide }
![One render inside Pagestone: it validates the request and its design; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-dark.svg#only-dark){ .layout-wide }
![One render inside Pagestone: it validates the request and its design; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-narrow-light.svg#only-light){ .layout-narrow }
![One render inside Pagestone: it validates the request and its design; reads the data, JSON or CSV; draws the diagrams with Mermaid; renders each block, charts with ECharts; fills the template: LiquidJS in a worker; prints in a sandboxed Chromium, then checks the PDF.](../images/pipeline-narrow-dark.svg#only-dark){ .layout-narrow }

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
