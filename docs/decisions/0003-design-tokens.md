---
title: Design tokens in DTCG form from one source, with print units
description: The design tokens follow the DTCG format with pt and mm added to its units, live in one TypeScript source from which the CSS custom properties and TypeScript constants are generated, and are named --ps- plus their path in CSS.
status: accepted
date: 2026-12-16
---

# 0003 Design tokens in DTCG form from one source, with print units

Source: [#4](https://github.com/eizedev/pagestone/issues/4)

## Context and Problem Statement

Templates, charts and diagrams all need the same colours, fonts and distances. In the maintainer's
earlier projects the tokens came in stages: a stylesheet first, then a kept copy for code that
cannot read CSS, then a check against literal values weeks later. The copy drifted from the
stylesheet, and hard-coded values stayed for months. PRODUCT.md names DTCG design tokens as the
standard Pagestone uses, but DTCG's `dimension` type allows only `px` and `rem`, and a printed page
is measured in points and millimetres.

## Considered Options

For the format:

- DTCG as it is: every length in `px` or `rem`, so `20mm` becomes `75.59px`.
- DTCG with `pt` and `mm` added to the units of `dimension`.
- A format of our own.

For the source:

- A stylesheet, with a kept copy of the values in code.
- One TypeScript source, from which the CSS custom properties and the TypeScript constants are
  generated.

## Decision Outcome

Chosen options: DTCG with `pt` and `mm` added, from one TypeScript source.

- The units are `px`, `rem`, `pt` and `mm`. Page measures and type sizes keep the numbers a designer
  writes. Everything else follows DTCG 2025.10: `$type`, `$value`, groups, aliases, colours as
  objects with a colour space and components. Pagestone reads a part of it, listed below.
- `src/engine/tokens/default.ts` holds the default design. `npm run tokens` writes the stylesheet
  and the constants from it, and a test fails while they are stale.
- In CSS a token is `--ps-` and its path joined with hyphens, such as `--ps-color-text-muted`. The
  prefix keeps the properties apart from a template's own. The names are
  [public interface](../versioning.md#what-is-public-interface).
- Token and group names use letters, digits, `_` and `-`, so each is a valid part of a CSS name.
  DTCG allows more.
- Colour and absolute length literals appear only in the token source and the generated files,
  apart from a list of exceptions with their reasons that only shrinks. A test fails on any other.

### The part of DTCG Pagestone reads

Source: [#11](https://github.com/eizedev/pagestone/issues/11), which added the token schema.

- Types: `color` in sRGB, `dimension`, `fontFamily`, `fontWeight` as a number, and `number`.
- Aliases in braces, and `$type` on a group for the tokens inside it.
- `$description`, `$extensions` and `$deprecated` on tokens and groups are accepted and ignored.
  Both of the last two are part of DTCG, and design tools write them, so their exports pass.
- Everything else is refused with an error, for example other types and colour spaces, `none` as a
  colour component, `$root` and `$extends`. A refused field is visible; an ignored one would change
  a design without a word.

### Consequences

- Good: code that draws without CSS, such as a chart rendered on the server, reads the same values
  as the templates, with no copy to keep.
- Good: page margins and type sizes read as a designer wrote them.
- Bad: a DTCG tool that checks units strictly rejects a token in `pt` or `mm`. A design meant for
  such a tool keeps its lengths in `px` or `rem`.
- Bad: a change to the tokens needs `npm run tokens` before the tests pass.
