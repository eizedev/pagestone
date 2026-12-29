---
title: Named values are filled in as plain text, and only declared ones
description: A report writes a value as {{name}} and declares each name; Pagestone fills the values in after the text is parsed, a missing value stops the render and an unused one warns.
status: accepted
date: 2026-12-29
---

# 0016 Named values are filled in as plain text, and only declared ones

Source: [#722](https://github.com/eizedev/pagestone/issues/722).

## Context and Problem Statement

One report prints for many customers and months, with a few words and numbers that change. How does a
report say where they go, and what can the values do to the report?

## Considered Options

- A template language in every text, with conditions and filters.
- Placeholders replaced in the source of a text, before its Markdown or HTML is read.
- Placeholders with a name only, declared in the report and filled in after the text is read.

## Decision Outcome

Chosen option: `{{name}}` with a name the report declares, filled in after the text is parsed and
sanitised. A value is data: it prints as plain text and changes no layout and no other value. In a link
it may fill a part of the address or a mail recipient, but never decides the host or adds a recipient.

- A declared value the request does not give, and a name the report does not declare, stop the
  render. A customer never gets a report with a gap.
- A value nobody uses is a warning, and so are braces that hold no name.
- A report that declares no values prints `{{name}}` as text.

### Consequences

- Good: a value from a customer's data needs no escaping by the caller and can bring in no markup.
- Good: a report can be checked against its declared values before any request comes.
- Bad: no conditions and no calculations. A text block picks one of several finished texts by a
  value; anything beyond that is the caller's work.
- Bad: a value cannot bring emphasis or a whole link into a text.
