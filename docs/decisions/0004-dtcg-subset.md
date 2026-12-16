---
title: The part of DTCG the token schema reads
description: The token schema reads five DTCG types and aliases, accepts and ignores $description, $extensions and $deprecated, and refuses every other part of DTCG with an error.
status: accepted
date: 2026-12-16
---

# 0004 The part of DTCG the token schema reads

Amends [0003](0003-design-tokens.md). Source: [#11](https://github.com/eizedev/pagestone/issues/11),
which added the token schema.

## Context and Problem Statement

0003 says Pagestone's tokens follow DTCG 2025.10. The token schema of #11 reads only what Pagestone
uses. DTCG has more: other types, other colour spaces, `$root`, `$extends`, and the fields
`$extensions` and `$deprecated`, which design tools write into their exports. Each part Pagestone
does not use is either refused or ignored.

## Considered Options

- Refuse everything Pagestone does not use.
- Ignore everything Pagestone does not use.
- Accept and ignore the fields that carry no design (`$description`, `$extensions`,
  `$deprecated`), and refuse the rest.

## Decision Outcome

Chosen option: accept and ignore the fields that carry no design, and refuse the rest.

- Types: `color` in sRGB, `dimension`, `fontFamily`, `fontWeight` as a number, and `number`.
- Aliases in braces, and `$type` on a group for the tokens inside it.
- `$description`, `$extensions` and `$deprecated` on tokens and groups are accepted and ignored.
- Everything else is refused with an error at its place, for example other types and colour
  spaces, `none` as a colour component, `$root` and `$extends`.

### Consequences

- Good: a design exported from a design tool passes with the data the tool adds.
- Good: a part of a design Pagestone cannot print is visible as an error. Ignoring it would change
  the design without a word.
- Bad: a design that uses another type or colour space must be converted before Pagestone reads it.
