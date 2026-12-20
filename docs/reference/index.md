---
title: Reference
description: The reference for the schemas, the blocks, the templates, the command line, the REST API, the MCP tools, the log and the settings of Pagestone.
---

# Reference

This section holds the exact details of each interface:

- the [schemas](schemas.md) of the report, the design tokens and the render request, with their
  limits and the errors validation returns
- the [blocks](blocks.md) a report is built from, and the [layout blocks](layout-blocks.md) that
  place them on the page, with an example of each
- the [formats](formats.md) of numbers and dates, and how exact numbers stay exact
- the [design token names](design-tokens.md): every token of the default design, with its CSS
  property and default value, and how the names are built
- the [templates](templates.md) Pagestone brings, with an example request for each
- the [command line](cli.md) `pagestone`: its commands, options, errors and exit codes
- the [problems](problems.md): every code of an error or a warning, with its level, what happened
  and what to do, and how a render fails on its warnings
- the [REST API](rest-api.md) under `/v1`: its routes, bodies, answers and OpenAPI document
- the [MCP tools](mcp.md) for AI clients, over stdio and over HTTP: the tools, their results and
  errors, the link to the PDF and the start page
- the [sign-in tokens](tokens.md) that sign callers in to the REST server: scopes, entries, answers and
  rotation
- the [webhooks](webhooks.md) a job sends when it is done: asking for one, verifying it, retries
  and what a webhook may reach
- [operations and logs](operations.md): how many renders the REST server runs at once, what each
  limit costs, its log, its settings and fields, and how to find a request's lines
- the [configuration](configuration.md): the operator's settings in a file or in `PAGESTONE_`
  environment variables, each with its default and the values it allows
- the [branding](branding.md) settings: the name, links and texts an operator replaces

[Versioning](../versioning.md) says what counts as the public interface, and the
[decision records](../decisions/index.md) hold the decisions behind it.
