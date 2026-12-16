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
[printing](printing.md) explains it. The [limits](limits.md) bound what one report prints, so
that a job fits the memory an operator gives it.

The same request gives the same PDF on every interface: REST, the command line and MCP.
[What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md) has the
whole picture.
