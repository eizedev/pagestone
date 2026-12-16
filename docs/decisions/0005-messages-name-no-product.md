---
title: Engine messages and schemas name no product
description: The engine's messages and the titles and descriptions of the JSON Schemas name no product, and the name appears only where a branding setting puts it.
status: accepted
date: 2026-12-16
---

# 0005 Engine messages and schemas name no product

Amends [0002](0002-neutral-and-offline.md). Source: [#138](https://github.com/eizedev/pagestone/issues/138),
raised by [#131](https://github.com/eizedev/pagestone/pull/131), which built the branding settings.

## Context and Problem Statement

0002 says that each setting an operator can replace has "a default that says Pagestone", and it
counts error texts among the places that show the name. #131 reworded the engine's messages and the
schema descriptions, which become validation hints, so that they name no product. The schema titles
lost the name too: "Report, schema version 1" instead of "Pagestone report, schema version 1". A
different name can then not leak through a validation hint. This differs from 0002's wording.

## Considered Options

- Neutral texts: the engine's messages and the schema titles and descriptions name no product. The
  name appears only where a branding setting puts it.
- The name passed through: the engine's errors, the schema hints and the schema titles get the
  branding name, with Pagestone as the default. The branding then reaches validation and the schema
  builder, and the schemas are built once per name.

## Decision Outcome

Chosen option: neutral texts, so that an operator who renames Pagestone never shows a name that is
not theirs.

- The texts of messages and errors name no product, by default and with any setting. This
  replaces "error texts" in 0002's list of what an operator can replace, on every interface, the
  MCP server's errors included. Where the command line puts its display name in front of a
  message, that name comes from a branding setting.
- The titles and descriptions of the JSON Schemas name no product, such as
  "Report, schema version 1".
- The name appears only where a branding setting puts it: the command line's display name and help,
  the PDF producer, the docs links and the support line. The OpenAPI and MCP titles take the name
  once they exist, as 0002 says.
- Everything else in 0002 stays: the other settings and their defaults, and what is fixed. A message
  still names the command `pagestone` where it is typed, such as `pagestone install-browser`.

[Branding](../reference/branding.md) describes the settings. A test reads every text of the code and
finds the name only in the branding defaults, the command `pagestone` and the `PAGESTONE_`
variables.

### Consequences

- Good: an operator renames the help, the PDFs and the links with the branding settings, and no
  message or schema shows the name Pagestone in their place.
- Good: the schema titles and descriptions are the same on every installation.
- Bad: a message or a schema alone does not say which product wrote it. Only a docs link, where
  the operator keeps one, points to the product.
