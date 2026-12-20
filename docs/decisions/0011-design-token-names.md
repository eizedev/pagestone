---
title: Design token names follow one scheme of groups and variants
description: A design token's variants are tokens of one group, the usual one named default, never a name with a hyphen suffix; a thing with one value is one token; status colours are named as the levels of a problem; and a design token may stand only where the default design has a token or nothing.
status: accepted
date: 2026-12-20
---

# 0011 Design token names follow one scheme of groups and variants

Amends [0003](0003-design-tokens.md), which names only the prefix and the characters of a token
name. Source: [#541](https://github.com/eizedev/pagestone/issues/541) and
[#547](https://github.com/eizedev/pagestone/issues/547), built in
[#625](https://github.com/eizedev/pagestone/pull/625).

## Context and Problem Statement

Token names are public interface, and they freeze with 0.1.0. Reviews of the names before that
found that the default design named its tokens in several ways. `border.width` was a token and
`border.width-strong` its variant with a hyphen suffix, while `color.line.default` and `color.line.strong` were tokens of
one group. The status colours were `ok`, `warn` and `bad`, while the problems they colour have the
levels `warning` and `critical`. In CSS a dot and a hyphen both become a hyphen, so a design that
wrote `border.width.strong` made the same property as the default `border.width-strong`. The
stylesheet took the design's value and the charts, which read the design by path, did not (#547).

## Considered Options

Both options come from #541:

- Keep the names, and record why in 0003.
- Rename now, such as `color.status.ok/warning/critical` and `border.width.default/strong`.

## Decision Outcome

Chosen option: rename now, so that the names follow one scheme. Reason not recorded beyond the
findings above.

- A group holds the variants of one thing, each a token of its own. Where one variant is the usual
  one, it is named `default`: `border.width.default` and `border.width.strong`.
- A variant is never a hyphen suffix of another token's name. A design token whose CSS property a
  default token has at another path is refused with `cssNameClash`, and the hint names the
  default's path (#547).
- A thing with one value is one token, such as `color.accent` and `border.radius`. A token holds
  no tokens, and a group is no token: a design token inside a default token, or where the default
  design has a group, is refused with `tokenPath`.
- The status colours are named as the [levels](../reference/problems.md) of a problem: `ok`,
  `warning` and `critical`.
- The other names stay. The reasons #541 gave: `font.size` names roles that match `chart` and
  `code`, and `font.line-height` is a valid DTCG name. Items 4 and 5 of #541, the close steps of
  `space` and `color.chart.negative` beside the numbered series, were not changed.
- The old names were never released, so they get no migration.
- [Design token names](../reference/design-tokens.md) explains the scheme in full and lists every
  token. `npm run tokens` writes its table from `src/engine/tokens/default.ts`, and a test fails
  while it is stale.

### Consequences

- Good: a variant sits beside its siblings, and a design cannot set a property under a second name.
- Good: a status colour has the name of the level it shows.
- Bad: a single token cannot get a variant later without a rename: `color.accent.hover` needs
  `color.accent` to become `color.accent.default`, which is a breaking change.
- Bad: a design that still sets `color.status.warn` adds a token no template reads, as any token
  of the design's own does, with no warning.
