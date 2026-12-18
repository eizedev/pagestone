---
title: Concepts
description: The parts of a Pagestone request - data, text, report schema, design tokens and templates - and the three interfaces that take it.
---

# Concepts

A request to Pagestone has four parts. The pages of this section explain each one as it is built.

| Part | What it is |
| --- | --- |
| [Data](data.md) | JSON or CSV with the numbers and rows of the report |
| [Text](text.md) | Markdown or HTML fragments, sanitised and printed in the operator's design |
| [Report schema](../reference/schemas.md#the-report) | which blocks go where: headings, text, tables, [charts](charts.md), [diagrams](diagrams.md) |
| [Design tokens](design-tokens.md) | how it looks, in the DTCG format: colours, fonts, spacing, page measures |

A [template](templates.md) lays out the blocks with the design tokens and the bundled fonts, and a
caller picks one of the operator's templates per call. The
[locale](locale.md) says how numbers, dates and times read, with each aspect set on its own.

Chromium prints the result to PDF, on a page that loads nothing and runs no script:
[printing](printing.md) explains it. Every SVG of a report passes the [SVG check](svg.md) first. The [limits](limits.md) bound what one report prints, so
that a job fits the memory an operator gives it.

The same request gives the same PDF on every interface: REST, the command line and MCP.
[What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md) has the
whole picture.

## The time limit of a render

A render has steps: on the [REST server](../reference/rest-api.md#the-time-limit), waiting for
its turn, then reading the data, drawing the diagrams, rendering the blocks, rendering the
template, and printing with the check of the finished PDF. Each step has limits of its own, such as
the template's 10 seconds. One time limit covers all of them together, so a render of many slow steps still ends.
It is 60 seconds by default. The setting `limits.jobTimeoutMs` changes it
([configuration](../reference/configuration.md)). A [job](../reference/rest-api.md#jobs) of the
REST server has a limit of its own, `jobs.timeoutMs`, and its wait does not count against it.

When the time runs out, the render fails with `job-timeout`, and the error names the step that was
running: `queue`, `data`, `diagrams`, `blocks`, `template` or `print`. What the render started stops at
once: the template's worker ends, and the browser context of the print or of a diagram closes with
its page.
The browser itself stays and serves the next render. A job its caller cancels stops the same way; code that calls
`renderPdf` stops a render with the option `signal`.

A step that has not stopped 10 seconds after the time ran out is no longer waited for: the render
fails then. A browser page left running that way counts as stuck. Its browser takes no new render
and closes once its other renders ended, and the next render starts a fresh browser. Such work
usually ends as its browser closes. The REST server's `/readyz` answers 503 while it does not:
the process then holds work it cannot end, and a restart frees it.
Starting the browser has a limit of its own, `limits.browserStartMs`, 30 seconds by default. A
start that takes longer fails with `launch`, and a later render starts a fresh browser. `/readyz`
answers 503 too while such a start goes on.

Reading the data and rendering one block run on the main thread and cannot be interrupted while
they run. Their own limits bound them. On a laptop, reading the data at the request's limit of
2 million cells took about 0.25 s. The slowest block measured, a pivot over 100,000 rows, took
about the same. A render stops between blocks, so a report of many such blocks ends at the time limit
too, and other work runs between its blocks.
