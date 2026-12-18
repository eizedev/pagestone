---
title: Reference
description: The reference for the schemas, the REST API, the command line, the MCP tools and the settings of Pagestone, added as each part is built.
---

# Reference

This section holds the exact details of each interface:

- the [schemas](schemas.md) of the report, the design tokens and the render request, with their
  limits and the errors validation returns
- the [blocks](blocks.md) a report is built from, and the [layout blocks](layout-blocks.md) that
  place them on the page, with an example of each
- the [formats](formats.md) of numbers and dates, and how exact numbers stay exact
- the [templates](templates.md) Pagestone brings, with an example request for each
- the [command line](cli.md) `pagestone`: its commands, options, errors and exit codes
- the [configuration](configuration.md): the operator's settings in a file or in `PAGESTONE_`
  environment variables, each with its default and the values it allows
- the [branding](branding.md) settings: the name, links and texts an operator replaces, with their
  `PAGESTONE_BRANDING_` environment variables

These come with the pull requests that build them:

- the REST API under `/v1`, with its OpenAPI document
- the MCP tools

Until then, [versioning](../versioning.md) says what counts as the public interface, and the
[decision records](../decisions/index.md) hold the decisions behind it.
