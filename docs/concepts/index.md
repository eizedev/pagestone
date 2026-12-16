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
| [Report schema](../reference/schemas.md#the-report) | which blocks go where: headings, text, tables, charts, diagrams |
| [Design tokens](design-tokens.md) | how it looks, in the DTCG format: colours, fonts, spacing, page measures |

A template lays out the blocks with the design tokens. The server brings templates for a report, an
SLA report, an invoice and documentation, and a caller picks one per call. The
[locale](locale.md) says how numbers, dates and times read, with each aspect set on its own.
[Diagrams](diagrams.md) come as Mermaid source and become images in the report.

Chromium prints the result to PDF, on a page that loads nothing and runs no script:
[printing](printing.md) explains it.

The same request gives the same PDF on every interface: REST, the command line and MCP.
[What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md) has the
whole picture.
