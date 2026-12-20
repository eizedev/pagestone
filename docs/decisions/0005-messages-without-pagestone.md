---
title: Engine messages and schemas do not name Pagestone
description: The text of the engine's messages and the titles and descriptions of the JSON Schemas do not name Pagestone, and the name appears only where a branding setting puts it.
status: accepted
date: 2026-12-16
---

# 0005 Engine messages and schemas do not name Pagestone

Amends [0002](0002-neutral-and-offline.md). Source: [#138](https://github.com/eizedev/pagestone/issues/138),
raised by [#131](https://github.com/eizedev/pagestone/pull/131), which built the branding settings.
Amended by [0007](0007-browser-consent.md) and [0010](0010-renamed-service-links.md).

## Context and Problem Statement

0002 says that each setting an operator can replace has "a default that says Pagestone", and it
counts error texts among the places that show the name. #131 reworded the engine's messages and the
schema descriptions, which become validation hints, so that they do not name Pagestone. The schema titles
lost the name too: "Report, schema version 1" instead of "Pagestone report, schema version 1". A
different name can then not leak through a validation hint. This differs from 0002's wording.

## Considered Options

- Neutral texts: the engine's messages and the schema titles and descriptions do not name
  Pagestone. The name appears only where a branding setting puts it.
- The name passed through: the engine's errors, the schema hints and the schema titles get the
  branding name, with Pagestone as the default. The branding then reaches validation and the schema
  builder, and the schemas are built once per name.

## Decision Outcome

Chosen option: neutral texts, so that an operator who renames Pagestone never shows a name that is
not theirs.

- The text of a message, its hint and its errors does not name Pagestone, whatever the branding
  settings say, apart from the command to type. This replaces "error texts" in 0002's list of what an operator can replace, on every
  interface, the MCP server's errors included.
- The titles and descriptions of the JSON Schemas do not name Pagestone, such as
  "Report, schema version 1".
- The name appears only where a branding setting puts it. Examples are the command line's display
  name, the docs links, the support line, the PDF producer, the webhook `User-Agent`, and the OpenAPI
  and MCP titles once they exist. 0002 and the [branding settings](../reference/branding.md) list
  them all. With the default settings, these say Pagestone and
  link its site.
- Other projects keep their names where Pagestone relies on them, such as Chromium in a message or
  the link to pivotkit's view format in the pivot block's description.
- Everything else in 0002 stays: the other settings and their defaults, and what is fixed, such as
  the command `pagestone` that a message names where it is typed.

[Branding](../reference/branding.md#removing-the-name-completely) describes the settings and the
test that checks this rule.

### Consequences

- Good: an operator renames the help, the PDFs and the links with the branding settings, and no
  message or schema shows the name Pagestone in their place.
- Bad: a message or a schema alone does not say which product wrote it.
